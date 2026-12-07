import { schema, type Db, type Transaction } from "@leadline/db";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { assertCan } from "../permissions/permissions.ts";
import { systemClock, type Clock } from "../providers/clock.ts";
import { asActor, created } from "../records/shared.ts";
import { claimRef } from "../schemas/queue.ts";
import type { Member } from "../workspaces/membership.ts";

const { callClaims, users } = schema;

/** A claim runs out after this long without activity on the lead (task 5.6). */
export const CLAIM_IDLE_MS = 15 * 60 * 1000;

/** Lead statuses still to be called. Qualified and unqualified leads are done with the queue. */
const WAITING_STATUSES = ["new", "contacted"] as const;

/**
 * How often "Next lead" tries again when someone claimed the lead it picked a moment earlier.
 * Each lost try means another person just got a lead, so retrying always makes progress; with
 * many people pressing at once a caller can lose several times in a row (5 wasn't enough for 20
 * at once on a slow CI machine). Running out says "no leads waiting", so err on the high side.
 */
const ATTEMPTS = 20;

export interface QueueDeps {
  clock: Clock;
}

export interface Claim {
  leadId: string;
  userId: string;
  /** The caller's name, or their email when they haven't set one. */
  name: string;
  expiresAt: Date;
  mine: boolean;
}

const expiryFrom = (now: Date) => new Date(now.getTime() + CLAIM_IDLE_MS);

/**
 * "Next lead" (task 5.6): lets go of the lead the actor was calling and claims another: the one
 * that has waited longest (never contacted first, then the longest since contact) among the leads they can
 * see that nobody else holds. Returns null when there's none.
 *
 * Many people can press it at once: `FOR UPDATE SKIP LOCKED` hands each a different lead, and the
 * unique claim per lead catches the rare pick of a lead someone claimed a moment before (then it
 * tries again).
 */
export async function nextLead(
  db: Db,
  actor: Member,
  deps: Partial<QueueDeps> = {},
): Promise<{ leadId: string; expiresAt: Date } | null> {
  assertCan(actor, "leads.call");
  const { clock } = { clock: systemClock, ...deps };
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const now = clock.now();
    const result = await asActor(db, actor, async (tx) => {
      // "Next" moves on: the lead being left goes back in the queue, but not to this person now.
      const left = await tx
        .delete(callClaims)
        .where(
          and(eq(callClaims.workspaceId, actor.workspaceId), eq(callClaims.userId, actor.userId)),
        )
        .returning({ leadId: callClaims.leadId });
      const skip = left.length
        ? sql`and l.id not in (${sql.join(
            left.map((l) => sql`${l.leadId}`),
            sql`, `,
          )})`
        : sql``;
      const [lead] = await tx.execute<{ id: string }>(sql`
        select l.id from public.leads l
        where l.workspace_id = ${actor.workspaceId}
          and l.archived_at is null
          and l.converted_at is null
          and l.status in (${sql.join(
            WAITING_STATUSES.map((s) => sql`${s}`),
            sql`, `,
          )})
          ${skip}
          and not exists (
            select 1 from public.call_claims c where c.lead_id = l.id and c.expires_at > ${now.toISOString()}::timestamptz
          )
        order by l.last_contacted_at asc nulls first, l.created_at, l.id
        limit 1
        for update of l skip locked`);
      if (!lead) return { done: true as const, claim: null };
      const expiresAt = expiryFrom(now);
      // A lead whose claim ran out is taken over; one someone holds is left alone.
      const [claim] = await tx
        .insert(callClaims)
        .values({
          ...created(actor),
          leadId: lead.id,
          userId: actor.userId,
          claimedAt: now,
          expiresAt,
        })
        .onConflictDoUpdate({
          target: callClaims.leadId,
          set: {
            userId: actor.userId,
            claimedAt: now,
            expiresAt,
            updatedAt: now,
            updatedBy: actor.userId,
          },
          setWhere: lte(callClaims.expiresAt, now),
        })
        .returning({ leadId: callClaims.leadId, expiresAt: callClaims.expiresAt });
      return claim ? { done: true as const, claim } : { done: false as const, claim: null };
    });
    if (result.done) return result.claim;
  }
  return null;
}

/** Stops calling a lead: the actor's claim on it goes, so the queue can hand it to someone else. */
export async function releaseClaim(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "leads.call");
  const { leadId } = claimRef.parse(input);
  await asActor(db, actor, async (tx) => {
    await tx
      .delete(callClaims)
      .where(and(eq(callClaims.leadId, leadId), eq(callClaims.userId, actor.userId)));
  });
}

/** Who is calling a lead now, or null when nobody is (or their claim ran out). */
export async function claimFor(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<QueueDeps> = {},
): Promise<Claim | null> {
  assertCan(actor, "records.read");
  const { clock } = { clock: systemClock, ...deps };
  const { leadId } = claimRef.parse(input);
  const [row] = await asActor(db, actor, (tx) =>
    tx
      .select({
        leadId: callClaims.leadId,
        userId: callClaims.userId,
        name: sql<string>`coalesce(nullif(${users.fullName}, ''), ${users.email})`,
        expiresAt: callClaims.expiresAt,
      })
      .from(callClaims)
      .innerJoin(users, eq(users.id, callClaims.userId))
      .where(and(eq(callClaims.leadId, leadId), gt(callClaims.expiresAt, clock.now()))),
  );
  return row ? { ...row, mine: row.userId === actor.userId } : null;
}

/**
 * Activity on a lead the actor is calling keeps their claim: it runs for another idle period from
 * `now`. Call inside the transaction that records the activity. A claim that already ran out, or
 * someone else's, is left alone.
 */
export async function renewClaim(
  tx: Transaction,
  actor: Member,
  leadId: string | null | undefined,
  now: Date,
): Promise<void> {
  if (!leadId) return;
  await tx
    .update(callClaims)
    .set({ expiresAt: expiryFrom(now), updatedAt: now, updatedBy: actor.userId })
    .where(
      and(
        eq(callClaims.leadId, leadId),
        eq(callClaims.userId, actor.userId),
        gt(callClaims.expiresAt, now),
      ),
    );
}
