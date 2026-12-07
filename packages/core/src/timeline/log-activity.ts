import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, eq, sql } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { systemClock, type Clock } from "../providers/clock.ts";
import { renewClaim } from "../queue/claims.ts";
import { asActor, found } from "../records/shared.ts";
import type { ListType } from "../schemas/lists.ts";
import { activityInput, CONTACT_TYPES } from "../schemas/timeline.ts";
import type { Member } from "../workspaces/membership.ts";

const { accounts, cases, contacts, deals, interactions, leads, outboxEvents } = schema;

/** The records an entry is filed under: the one it was logged on, plus its contact and company. */
export interface RecordLinks {
  contactId: string | null;
  accountId: string | null;
  leadId: string | null;
  dealId: string | null;
  caseId: string | null;
}

export interface OutboxEvent {
  workspaceId: string;
  topic: string;
  payload: Record<string, unknown>;
}

export interface ActivityDeps {
  clock: Clock;
  /** Adds an event to the outbox, inside the caller's transaction. */
  publish: (tx: Transaction, actor: Member, event: OutboxEvent) => Promise<void>;
}

/** The transactional outbox: the event commits or rolls back with the change it describes. */
export async function writeOutboxEvent(
  tx: Transaction,
  actor: Member,
  event: OutboxEvent,
): Promise<void> {
  await tx.insert(outboxEvents).values({
    workspaceId: event.workspaceId,
    topic: event.topic,
    payload: event.payload,
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });
}

const DEFAULT_DEPS: ActivityDeps = { clock: systemClock, publish: writeOutboxEvent };

const NOUNS: Record<ListType, string> = {
  contact: "contact",
  account: "company",
  lead: "lead",
  deal: "deal",
  case: "case",
};

/**
 * Works out what an entry logged on `record` is filed under: a contact's company, a deal's or a
 * case's contact and company. The record must be active and in the actor's workspace.
 */
export async function linksFor(
  tx: Transaction,
  actor: Member,
  record: { type: ListType; id: string },
): Promise<RecordLinks> {
  const links: RecordLinks = {
    contactId: null,
    accountId: null,
    leadId: null,
    dealId: null,
    caseId: null,
  };
  const ws = actor.workspaceId;
  const missing = () =>
    new ValidationError("Some fields need fixing.", [
      { path: "record", message: `That ${NOUNS[record.type]} doesn't exist or was archived.` },
    ]);
  switch (record.type) {
    case "contact": {
      const [row] = await tx
        .select({ accountId: contacts.accountId })
        .from(contacts)
        .where(
          and(eq(contacts.id, record.id), eq(contacts.workspaceId, ws), notArchived(contacts)),
        );
      if (!row) throw missing();
      return { ...links, contactId: record.id, accountId: row.accountId };
    }
    case "account": {
      const [row] = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(
          and(eq(accounts.id, record.id), eq(accounts.workspaceId, ws), notArchived(accounts)),
        );
      if (!row) throw missing();
      return { ...links, accountId: record.id };
    }
    case "lead": {
      const [row] = await tx
        .select({ id: leads.id })
        .from(leads)
        .where(and(eq(leads.id, record.id), eq(leads.workspaceId, ws), notArchived(leads)));
      if (!row) throw missing();
      return { ...links, leadId: record.id };
    }
    case "deal": {
      const [row] = await tx
        .select({ contactId: deals.contactId, accountId: deals.accountId })
        .from(deals)
        .where(and(eq(deals.id, record.id), eq(deals.workspaceId, ws), notArchived(deals)));
      if (!row) throw missing();
      return { ...links, dealId: record.id, contactId: row.contactId, accountId: row.accountId };
    }
    case "case": {
      const [row] = await tx
        .select({ contactId: cases.contactId, accountId: cases.accountId })
        .from(cases)
        .where(and(eq(cases.id, record.id), eq(cases.workspaceId, ws), notArchived(cases)));
      if (!row) throw missing();
      return { ...links, caseId: record.id, contactId: row.contactId, accountId: row.accountId };
    }
  }
}

/** Moves last-contacted forward on the people and companies involved (never backwards). */
async function touchLastContacted(
  tx: Transaction,
  actor: Member,
  links: RecordLinks,
  occurredAt: Date,
  type: string,
): Promise<void> {
  const set = (table: typeof contacts | typeof accounts | typeof leads) => ({
    lastContactedAt: sql`greatest(${table.lastContactedAt}, ${occurredAt.toISOString()}::timestamptz)`,
    lastInteractionType: sql`case when ${table.lastContactedAt} is null
      or ${table.lastContactedAt} <= ${occurredAt.toISOString()}::timestamptz
      then ${type} else ${table.lastInteractionType} end`,
  });
  const ws = actor.workspaceId;
  if (links.contactId) {
    await tx
      .update(contacts)
      .set(set(contacts))
      .where(and(eq(contacts.id, links.contactId), eq(contacts.workspaceId, ws)));
  }
  if (links.accountId) {
    await tx
      .update(accounts)
      .set(set(accounts))
      .where(and(eq(accounts.id, links.accountId), eq(accounts.workspaceId, ws)));
  }
  if (links.leadId) {
    await tx
      .update(leads)
      .set(set(leads))
      .where(and(eq(leads.id, links.leadId), eq(leads.workspaceId, ws)));
  }
}

/**
 * Logs a call, email, WhatsApp message, meeting or note. One transaction writes the timeline
 * entry, moves last-contacted on the contact, company or lead (not for notes), and adds an
 * "interaction.logged" outbox event; if any step fails, none of it is kept.
 */
export async function logActivity(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<ActivityDeps> = {},
): Promise<{ id: string; occurredAt: Date }> {
  assertCan(actor, "activities.log");
  const { clock, publish } = { ...DEFAULT_DEPS, ...deps };
  const data = activityInput.parse(input);
  const now = clock.now();
  const occurredAt = data.occurredAt ? new Date(data.occurredAt) : now;
  // A minute of slack for clocks that disagree a little.
  if (occurredAt.getTime() > now.getTime() + 60_000) {
    throw new ValidationError("Some fields need fixing.", [
      { path: "occurredAt", message: "That's in the future. Schedule a task instead." },
    ]);
  }
  return asActor(db, actor, async (tx) => {
    const links = await linksFor(tx, actor, data.record);
    const [row] = await tx
      .insert(interactions)
      .values({
        workspaceId: actor.workspaceId,
        occurredAt,
        type: data.type,
        direction: data.direction ?? null,
        subject: data.subject ?? null,
        body: data.body,
        callOutcome: data.callOutcome ?? null,
        durationSeconds: data.durationSeconds ?? null,
        ...links,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning({ id: interactions.id, occurredAt: interactions.occurredAt });
    const entry = found(row, "timeline entry");
    // Working a lead from the call queue keeps it yours for another idle period (task 5.6).
    await renewClaim(tx, actor, links.leadId, now);
    if (CONTACT_TYPES.has(data.type)) {
      await touchLastContacted(tx, actor, links, occurredAt, data.type);
    }
    await publish(tx, actor, {
      workspaceId: actor.workspaceId,
      topic: "interaction.logged",
      payload: {
        interactionId: entry.id,
        occurredAt: entry.occurredAt.toISOString(),
        type: data.type,
        ...links,
      },
    });
    return entry;
  });
}
