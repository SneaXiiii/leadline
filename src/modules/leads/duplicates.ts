import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db } from "@/db";
import { requireRole } from "@/lib/auth/roles";
import type { AppUser } from "@/lib/auth/users";
import { UserError } from "@/lib/errors";

const { leads, users, activities, notes, tasks, leadSourceLinks, duplicateDismissals } = schema;

/**
 * Duplicate detection and merging. Two leads are possible duplicates when they share a phone
 * number or an email address (both are stored cleaned, so "0300 1234567" and "+92 300 1234567"
 * already match). Nothing is merged automatically: a manager reviews each group.
 */
export type DuplicateField = "phone" | "email";

export interface DuplicateLead {
  id: string;
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  ownerName: string | null;
  createdAt: Date;
  /** How much history the lead has, to help pick which one to keep. */
  activityCount: number;
}

export interface DuplicateGroup {
  field: DuplicateField;
  /** The phone or email the leads share. */
  value: string;
  leads: DuplicateLead[];
}

/** Merging removes leads, so it is for managers and admins. */
const REVIEW_ROLE = "manager";

/** Every shared phone and email in the workspace that hasn't been dismissed, as `field, value, size`. */
function groupsQuery(workspaceId: string) {
  return sql`
    select g.field, g.value, g.size
    from (
      select 'phone' as field, phone as value, count(*)::int as size
      from ${leads} where workspace_id = ${workspaceId} and phone is not null
      group by phone having count(*) > 1
      union all
      select 'email' as field, email as value, count(*)::int as size
      from ${leads} where workspace_id = ${workspaceId} and email is not null
      group by email having count(*) > 1
    ) g
    where not exists (
      select 1 from ${duplicateDismissals} d
      where d.workspace_id = ${workspaceId} and d.field = g.field and d.value = g.value
    )`;
}

/** How many groups of possible duplicates are waiting for review. */
export async function countDuplicateGroups(db: Db, workspaceId: string): Promise<number> {
  const [row] = await db.execute<{ total: number }>(
    sql`select count(*)::int as total from (${groupsQuery(workspaceId)}) groups`,
  );
  return row.total;
}

/** A page of duplicate groups with their leads, biggest groups first. */
export async function listDuplicateGroups(
  db: Db,
  actor: AppUser | null,
  options: { limit?: number; offset?: number } = {},
): Promise<{ total: number; groups: DuplicateGroup[] }> {
  const { workspaceId } = requireRole(actor, REVIEW_ROLE).membership;
  const limit = Math.min(100, Math.max(1, options.limit ?? 25));
  const offset = Math.max(0, options.offset ?? 0);

  const total = await countDuplicateGroups(db, workspaceId);
  const page = await db.execute<{ field: DuplicateField; value: string }>(
    sql`${groupsQuery(workspaceId)} order by g.size desc, g.field, g.value
        limit ${limit} offset ${offset}`,
  );
  if (page.length === 0) return { total, groups: [] };

  const values = (field: DuplicateField) =>
    page.filter((group) => group.field === field).map((group) => group.value);
  const phones = values("phone");
  const emails = values("email");
  const rows = await db
    .select({
      id: leads.id,
      name: leads.name,
      company: leads.company,
      phone: leads.phone,
      email: leads.email,
      status: leads.status,
      ownerName: users.name,
      createdAt: leads.createdAt,
      activityCount: sql<number>`(select count(*)::int from ${activities}
                                  where ${activities.leadId} = ${leads.id})`,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.ownerId))
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        sql`(${phones.length > 0 ? inArray(leads.phone, phones) : sql`false`}
             or ${emails.length > 0 ? inArray(leads.email, emails) : sql`false`})`,
      ),
    )
    .orderBy(asc(leads.createdAt), asc(leads.id));

  return {
    total,
    groups: [...page].map(({ field, value }) => ({
      field,
      value,
      leads: rows.filter((lead) => lead[field] === value),
    })),
  };
}

/** "These really are different people": the group stops showing up for review. */
export async function dismissDuplicateGroup(
  db: Db,
  actor: AppUser | null,
  input: { field: string; value: string },
): Promise<void> {
  const member = requireRole(actor, REVIEW_ROLE);
  if (input.field !== "phone" && input.field !== "email") throw new UserError("Unknown group.");
  if (!input.value) throw new UserError("Unknown group.");
  await db
    .insert(duplicateDismissals)
    .values({
      workspaceId: member.membership.workspaceId,
      field: input.field,
      value: input.value,
      dismissedBy: member.id,
    })
    .onConflictDoNothing();
}

type Lead = typeof leads.$inferSelect;

/**
 * Merges duplicates into the lead being kept, in one transaction:
 *
 * - the kept lead's blank fields are filled from the others (it never loses a value);
 * - every activity, note, callback and sheet link of the others moves to it;
 * - a "merge" activity records who merged what, including the removed leads' details;
 * - the other leads are deleted.
 *
 * Activities can't be updated (they are append-only), so they are copied across with their
 * original author and time before the old lead goes.
 */
export async function mergeLeads(
  db: Db,
  actor: AppUser | null,
  input: { keepId: string; mergeIds: string[] },
  now: Date,
): Promise<Lead> {
  const member = requireRole(actor, REVIEW_ROLE);
  const { workspaceId } = member.membership;
  const mergeIds = [...new Set(input.mergeIds)].filter((id) => id !== input.keepId);
  if (mergeIds.length === 0) throw new UserError("Pick at least one lead to merge into this one.");
  if (mergeIds.length > 50) throw new UserError("Merge at most 50 leads at a time.");

  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(leads)
      .where(
        and(eq(leads.workspaceId, workspaceId), inArray(leads.id, [input.keepId, ...mergeIds])),
      )
      .orderBy(asc(leads.createdAt), asc(leads.id))
      .for("update");
    const keep = locked.find((lead) => lead.id === input.keepId);
    const others = locked.filter((lead) => lead.id !== input.keepId);
    if (!keep || others.length !== mergeIds.length) {
      throw new UserError("Some of these leads no longer exist. Reload and try again.");
    }
    const otherIds = others.map((lead) => lead.id);

    // Fields: the kept lead wins; the others only fill its gaps, oldest first.
    const merged = { ...keep };
    for (const other of others) {
      merged.name ??= other.name;
      merged.company ??= other.company;
      merged.phone ??= other.phone;
      merged.email ??= other.email;
      merged.ownerId ??= other.ownerId;
      merged.timezone ??= other.timezone;
      merged.custom = { ...other.custom, ...merged.custom };
      merged.review = { ...other.review, ...merged.review };
      if (
        other.lastContactedAt &&
        (!merged.lastContactedAt || other.lastContactedAt > merged.lastContactedAt)
      ) {
        merged.lastContactedAt = other.lastContactedAt;
      }
    }
    // A review note about a phone or email is moot once the lead has a good one.
    if (merged.phone) delete merged.review.phone;
    if (merged.email) delete merged.review.email;

    // History: copy the others' activities onto the kept lead, as they happened.
    await tx.execute(sql`
      insert into ${activities} (workspace_id, lead_id, actor_id, type, data, occurred_at, created_at)
      select workspace_id, ${keep.id}::uuid, actor_id, type, data, occurred_at, created_at
      from ${activities} where ${inArray(activities.leadId, otherIds)}`);
    await tx.update(notes).set({ leadId: keep.id }).where(inArray(notes.leadId, otherIds));

    // Callbacks: a lead can have one open callback, so the earliest stays open and the rest
    // are cancelled rather than lost.
    const openCallbacks = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          inArray(tasks.leadId, [keep.id, ...otherIds]),
          eq(tasks.kind, "callback"),
          eq(tasks.status, "open"),
        ),
      )
      .orderBy(asc(tasks.dueAt), asc(tasks.id));
    const cancelled = openCallbacks.slice(1).map((task) => task.id);
    if (cancelled.length > 0) {
      await tx.update(tasks).set({ status: "cancelled" }).where(inArray(tasks.id, cancelled));
    }
    await tx.update(tasks).set({ leadId: keep.id }).where(inArray(tasks.leadId, otherIds));

    // Sheet links: a lead links to a sheet once. Links to sheets the kept lead isn't in yet
    // move over; a second row in the same sheet has nowhere to go and is dropped with its lead.
    await tx.execute(sql`
      update ${leadSourceLinks} l set lead_id = ${keep.id}
      where ${inArray(sql`l.lead_id`, otherIds)}
        and not exists (
          select 1 from ${leadSourceLinks} k
          where k.lead_id = ${keep.id} and k.source_id = l.source_id)
        and l.id = (
          select min(m.id::text)::uuid from ${leadSourceLinks} m
          where ${inArray(sql`m.lead_id`, otherIds)} and m.source_id = l.source_id)`);

    await tx.insert(activities).values({
      workspaceId,
      leadId: keep.id,
      actorId: member.id,
      type: "merge",
      data: {
        mergedLeads: others.map(({ id, name, company, phone, email, status, createdAt }) => ({
          id,
          name,
          company,
          phone,
          email,
          status,
          createdAt: createdAt.toISOString(),
        })),
        cancelledCallbacks: cancelled.length,
      },
      occurredAt: now,
      createdAt: now,
    });

    await tx.delete(leads).where(inArray(leads.id, otherIds));
    const [saved] = await tx
      .update(leads)
      .set({
        name: merged.name,
        company: merged.company,
        phone: merged.phone,
        email: merged.email,
        ownerId: merged.ownerId,
        timezone: merged.timezone,
        custom: merged.custom,
        review: merged.review,
        lastContactedAt: merged.lastContactedAt,
        version: keep.version + 1,
        updatedAt: now,
      })
      .where(eq(leads.id, keep.id))
      .returning();
    return saved;
  });
}
