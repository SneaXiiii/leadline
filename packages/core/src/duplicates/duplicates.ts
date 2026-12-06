import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, saveChanges } from "../records/shared.ts";
import {
  duplicatesQuery,
  mergeInput,
  type MergeField,
  type MergeType,
} from "../schemas/duplicates.ts";
import type { Member } from "../workspaces/membership.ts";

// Duplicates (task 4.9): contacts or leads that share a normalised email or an E.164 phone, and
// merging two of them. The kept record takes the chosen values; the other is archived with
// `merged_into_id`, its tasks, deals, cases and consents move over, and its timeline (append-only,
// so its entries can't move) shows under the kept record.

const { accounts, cases, consents, contacts, deals, leads, tasks } = schema;

export interface DuplicateRecord {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  /** A lead's company, or the name of the company a contact is linked to. */
  company: string | null;
  source: string | null;
  timezone: string | null;
  createdAt: Date;
}

export interface DuplicateGroup {
  /** What they share, e.g. "Same email: sara@example.com". */
  reason: string;
  records: DuplicateRecord[];
}

/** The most groups shown at once; merge some and look again. */
const MAX_GROUPS = 100;

async function candidates(tx: Transaction, workspaceId: string, type: MergeType) {
  const table = type === "lead" ? leads : contacts;
  const active = and(
    eq(table.workspaceId, workspaceId),
    notArchived(table),
    type === "lead" ? ne(leads.status, "converted") : undefined,
  );
  const shared = (column: typeof table.emailNormalized | typeof table.phoneE164) =>
    tx
      .select({ value: column })
      .from(table)
      .where(and(active, isNotNull(column)))
      .groupBy(column)
      .having(sql`count(*) > 1`);
  const where = and(
    active,
    or(
      inArray(table.emailNormalized, shared(table.emailNormalized)),
      inArray(table.phoneE164, shared(table.phoneE164)),
    ),
  );
  if (type === "lead") {
    const rows = await tx.select().from(leads).where(where).orderBy(asc(leads.createdAt));
    return rows.map((r) => ({ ...r, company: r.companyName, timezone: null }));
  }
  const rows = await tx
    .select({ contact: contacts, company: accounts.name })
    .from(contacts)
    .leftJoin(accounts, eq(accounts.id, contacts.accountId))
    .where(where)
    .orderBy(asc(contacts.createdAt));
  return rows.map(({ contact, company }) => ({ ...contact, company, source: null }));
}

/** Groups of contacts or leads that share an email or a phone (either joins a group). */
export async function findDuplicates(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<DuplicateGroup[]> {
  assertCan(actor, "records.merge");
  const { type } = duplicatesQuery.parse(input);
  return asActor(db, actor, async (tx) => {
    const rows = await candidates(tx, actor.workspaceId, type);
    // Union-find: records sharing an email or a phone end up in one group.
    const parent = new Map(rows.map((r) => [r.id, r.id]));
    const root = (id: string): string => {
      const up = parent.get(id) ?? id;
      if (up === id) return id;
      const top = root(up);
      parent.set(id, top);
      return top;
    };
    const firstWith = new Map<string, string>();
    const reasonOf = new Map<string, string>();
    for (const r of rows) {
      for (const [kind, value] of [
        ["email", r.emailNormalized],
        ["phone", r.phoneE164],
      ] as const) {
        if (!value) continue;
        const key = `${kind}:${value}`;
        const other = firstWith.get(key);
        if (!other) {
          firstWith.set(key, r.id);
          continue;
        }
        const a = root(other);
        const b = root(r.id);
        if (a !== b) parent.set(b, a);
        reasonOf.set(a, reasonOf.get(a) ?? `Same ${kind}: ${value}`);
      }
    }
    const groups = new Map<string, DuplicateRecord[]>();
    for (const r of rows) {
      const top = root(r.id);
      groups.set(top, [
        ...(groups.get(top) ?? []),
        {
          id: r.id,
          firstName: r.firstName,
          lastName: r.lastName,
          email: r.email,
          phone: r.phoneE164 ?? r.phoneRaw,
          title: r.title,
          company: r.company,
          source: r.source,
          timezone: r.timezone,
          createdAt: r.createdAt,
        },
      ]);
    }
    return [...groups.entries()]
      .filter(([, records]) => records.length > 1)
      .slice(0, MAX_GROUPS)
      .map(([top, records]) => ({ reason: reasonOf.get(top) ?? "Same email or phone", records }));
  });
}

/** The record columns behind each field a merge can take from the other record. */
const COLUMNS: Record<MergeField, Record<MergeType, string[]>> = {
  name: { lead: ["firstName", "lastName"], contact: ["firstName", "lastName"] },
  email: { lead: ["email", "emailNormalized"], contact: ["email", "emailNormalized"] },
  phone: {
    lead: ["phoneRaw", "phoneE164", "phoneCountry", "phoneInvalid"],
    contact: ["phoneRaw", "phoneE164", "phoneCountry", "phoneInvalid"],
  },
  title: { lead: ["title"], contact: ["title"] },
  company: { lead: ["companyName"], contact: ["accountId"] },
  source: { lead: ["source"], contact: [] },
  timezone: { lead: [], contact: ["timezone"] },
};

export interface MergeResult {
  keptId: string;
  /** What moved from the merged record. */
  moved: { tasks: number; deals: number; cases: number; consents: number };
}

/**
 * Merges `mergeId` into `keepId`: the kept record takes the fields listed in `take` from the
 * other one (and any custom values it lacks), the other's tasks, deals, cases, consents and
 * converted leads move over, and the other is archived as merged. Both timelines show on the
 * kept record.
 */
export async function mergeRecords(db: Db, actor: Member, input: unknown): Promise<MergeResult> {
  assertCan(actor, "records.merge");
  const { type, keepId, mergeId, take } = mergeInput.parse(input);
  if (keepId === mergeId) throw new ValidationError("Choose two different records to merge.");
  return asActor(db, actor, async (tx) => {
    const table = type === "lead" ? leads : contacts;
    // Lock both, in id order so two merges of the same pair can't deadlock.
    const locked = await tx
      .select()
      .from(table)
      .where(and(inArray(table.id, [keepId, mergeId]), notArchived(table)))
      .orderBy(asc(table.id))
      .for("update");
    const kept = locked.find((r) => r.id === keepId);
    const merged = locked.find((r) => r.id === mergeId);
    if (!kept || !merged) throw new NotFoundError(`One of those ${type}s isn't here any more.`);
    if (locked.some((r) => "status" in r && r.status === "converted")) {
      throw new ValidationError("A converted lead can't be merged. Merge the contacts instead.");
    }

    const from = merged as unknown as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    for (const field of take)
      for (const column of COLUMNS[field][type]) patch[column] = from[column];
    // Custom values the kept record doesn't have come over; its own win.
    patch.customFields = { ...merged.customFields, ...kept.customFields };
    await saveChanges(tx, actor, type, kept, patch, (set) =>
      type === "lead"
        ? tx.update(leads).set(set).where(eq(leads.id, keepId)).returning()
        : tx.update(contacts).set(set).where(eq(contacts.id, keepId)).returning(),
    );

    const touch = { updatedBy: actor.userId, updatedAt: new Date() };
    const link = type === "lead" ? tasks.leadId : tasks.contactId;
    const movedTasks = await tx
      .update(tasks)
      .set({ [type === "lead" ? "leadId" : "contactId"]: keepId, ...touch })
      .where(eq(link, mergeId))
      .returning({ id: tasks.id });
    const moved = { tasks: movedTasks.length, deals: 0, cases: 0, consents: 0 };
    if (type === "contact") {
      moved.deals = (
        await tx
          .update(deals)
          .set({ contactId: keepId, ...touch, version: sql`${deals.version} + 1` })
          .where(eq(deals.contactId, mergeId))
          .returning({ id: deals.id })
      ).length;
      moved.cases = (
        await tx
          .update(cases)
          .set({ contactId: keepId, ...touch, version: sql`${cases.version} + 1` })
          .where(eq(cases.contactId, mergeId))
          .returning({ id: cases.id })
      ).length;
      await tx
        .update(leads)
        .set({ convertedContactId: keepId, ...touch })
        .where(eq(leads.convertedContactId, mergeId));
      // A consent moves unless the kept contact already has one for that channel (that one stands).
      moved.consents = (
        await tx
          .update(consents)
          .set({ contactId: keepId, ...touch })
          .where(
            and(
              eq(consents.contactId, mergeId),
              sql`${consents.channel} not in (select channel from ${consents} where contact_id = ${keepId})`,
            ),
          )
          .returning({ id: consents.id })
      ).length;
    }
    // Records merged into this one earlier now point at the kept one.
    const mergedInto = type === "lead" ? leads.mergedIntoId : contacts.mergedIntoId;
    await tx.update(table).set({ mergedIntoId: keepId }).where(eq(mergedInto, mergeId));
    await tx
      .update(table)
      .set({
        archivedAt: new Date(),
        mergedIntoId: keepId,
        ...touch,
        version: merged.version + 1,
      })
      .where(eq(table.id, mergeId));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: `${type}.merged`,
      entityType: type,
      entityId: mergeId,
      oldValues: { archivedAt: null },
      newValues: { mergedIntoId: keepId, took: take, moved },
    });
    return { keptId: keepId, moved };
  });
}

/** Ids of records merged into `id`, whose timelines show under it. */
export async function mergedIds(tx: Transaction, type: MergeType, id: string): Promise<string[]> {
  const table = type === "lead" ? leads : contacts;
  const rows = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(type === "lead" ? leads.mergedIntoId : contacts.mergedIntoId, id));
  return rows.map((r) => r.id);
}
