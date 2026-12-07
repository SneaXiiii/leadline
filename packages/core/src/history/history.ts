import { schema, type Db, type Transaction } from "@leadline/db";
import { and, desc, eq, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { recordAudit } from "../audit/record.ts";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, isActive } from "../records/shared.ts";
import { updateRecord, type SavedRecord } from "../records/write.ts";
import { undoInput } from "../schemas/history.ts";
import { LIST_TYPES, type ListType } from "../schemas/lists.ts";
import {
  accountUpdate,
  caseUpdate,
  contactUpdate,
  dealUpdate,
  leadUpdate,
  recordRef,
} from "../schemas/records.ts";
import type { Member } from "../workspaces/membership.ts";

const { accounts, auditLog, casePriorities, cases, caseStatuses, contacts, deals, leads } = schema;
const { pipelines, pipelineStages, users } = schema;

const TABLES: Record<ListType, PgTable> = {
  contact: contacts,
  account: accounts,
  lead: leads,
  deal: deals,
  case: cases,
};

/** The fields a person can set on each type, as the update schemas name them. */
const settable = (shape: object): ReadonlySet<string> =>
  new Set(Object.keys(shape).filter((k) => !["id", "version", "expected"].includes(k)));
const INPUT_FIELDS: Record<ListType, ReadonlySet<string>> = {
  contact: settable(contactUpdate.shape),
  account: settable(accountUpdate.shape),
  lead: settable(leadUpdate.shape),
  deal: settable(dealUpdate.shape),
  case: settable(caseUpdate.shape),
};

/** Stored columns that are worked out from others, so history leaves them out. */
const DERIVED = new Set(["phoneE164", "phoneInvalid", "emailNormalized"]);

/** A stored column as people (and the forms) name it: the number as typed is "phone". */
const fieldOf = (column: string) => (column === "phoneRaw" ? "phone" : column);

const isListType = (value: string): value is ListType => LIST_TYPES.includes(value as ListType);
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface HistoryChange {
  /** The field as the forms name it: "phone", "stageId", "customFields.budget_band". */
  field: string;
  from: unknown;
  to: unknown;
}

export interface HistoryEntry {
  id: string;
  /** "created", "updated", "archived", "assigned", "converted", "undone", ... */
  verb: string;
  actorName: string | null;
  at: Date;
  changes: HistoryChange[];
  /** An update that can still be undone. */
  undoable: boolean;
  /** Someone undid this update since. */
  undone: boolean;
  /** For an undo: when the change it reversed was made. */
  undidChangeAt: Date | null;
}

export interface RecordHistory {
  entries: HistoryEntry[];
  /** Names for the ids in changes (companies, contacts, stages, statuses, priorities, people). */
  names: Record<string, string>;
}

/** At most this many entries, newest first. */
export const HISTORY_LIMIT = 100;

/** Field by field, what an audit entry changed. Custom fields count one by one. */
function changesOf(oldValues: unknown, newValues: unknown): HistoryChange[] {
  const before = asObject(oldValues);
  const after = asObject(newValues);
  const changes: HistoryChange[] = [];
  for (const column of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (DERIVED.has(column)) continue;
    if (column === "customFields") {
      const from = asObject(before.customFields);
      const to = asObject(after.customFields);
      for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
        if (!same(from[key], to[key])) {
          changes.push({
            field: `customFields.${key}`,
            from: from[key] ?? null,
            to: to[key] ?? null,
          });
        }
      }
      continue;
    }
    if (!same(before[column], after[column])) {
      changes.push({
        field: fieldOf(column),
        from: before[column] ?? null,
        to: after[column] ?? null,
      });
    }
  }
  return changes;
}

/**
 * What an update would need to send to put its fields back: the old values as update input, and
 * the new values as `expected` (task 5.3), so an undo never overwrites a later change. Null when
 * none of its fields can be set by a person (e.g. only the owner changed).
 */
function undoPlan(
  type: ListType,
  changes: readonly HistoryChange[],
): { input: Record<string, unknown>; expected: Record<string, unknown> } | null {
  const input: Record<string, unknown> = {};
  const expected: Record<string, unknown> = {};
  for (const { field, from, to } of changes) {
    if (field.startsWith("customFields.")) {
      if (!INPUT_FIELDS[type].has("customFields")) continue;
      const key = field.slice("customFields.".length);
      input.customFields = { ...asObject(input.customFields), [key]: from };
      expected.customFields = { ...asObject(expected.customFields), [key]: to };
    } else if (INPUT_FIELDS[type].has(field)) {
      input[field] = from;
      expected[field] = to;
    }
  }
  return Object.keys(input).length ? { input, expected } : null;
}

/** The ids of undone updates among `markers` (undo entries). */
const undoneIds = (markers: readonly { newValues: unknown }[]) =>
  new Set(
    markers
      .map((m) => asObject(m.newValues).undoOf)
      .filter((id): id is string => typeof id === "string"),
  );

/** Where the name of each kind of id comes from. */
const NAME_SOURCES: Record<string, { table: PgTable; id: AnyColumn; name: SQL }> = {
  accountId: { table: accounts, id: accounts.id, name: sql`${accounts.name}` },
  contactId: {
    table: contacts,
    id: contacts.id,
    name: sql`nullif(btrim(${contacts.firstName} || ' ' || ${contacts.lastName}), '')`,
  },
  pipelineId: { table: pipelines, id: pipelines.id, name: sql`${pipelines.name}` },
  stageId: { table: pipelineStages, id: pipelineStages.id, name: sql`${pipelineStages.name}` },
  statusId: { table: caseStatuses, id: caseStatuses.id, name: sql`${caseStatuses.name}` },
  priorityId: { table: casePriorities, id: casePriorities.id, name: sql`${casePriorities.name}` },
  ownerId: {
    table: users,
    id: users.id,
    name: sql`coalesce(nullif(${users.fullName}, ''), ${users.email})`,
  },
};

/** Names for the ids that changes point at, under the reader's own row-level security. */
async function namesFor(tx: Transaction, entries: readonly HistoryEntry[]) {
  const names: Record<string, string> = {};
  for (const [field, source] of Object.entries(NAME_SOURCES)) {
    const ids = new Set(
      entries.flatMap((e) =>
        e.changes
          .filter((c) => c.field === field)
          .flatMap((c) => [c.from, c.to])
          .filter((v): v is string => typeof v === "string"),
      ),
    );
    if (!ids.size) continue;
    const rows = await tx
      .select({ id: sql<string>`${source.id}`, name: sql<string | null>`${source.name}` })
      .from(source.table)
      .where(inArray(source.id, [...ids]));
    for (const row of rows) if (row.name) names[row.id] = row.name;
  }
  return names;
}

/**
 * A record's history (task 5.7): who added it, changed which fields from what to what, assigned,
 * archived or converted it, newest first. Updates that can still be put back are marked undoable.
 */
export async function recordHistory(db: Db, actor: Member, input: unknown): Promise<RecordHistory> {
  assertCan(actor, "records.read");
  const { type, id } = recordRef.parse(input);
  return asActor(db, actor, async (tx) => {
    if (!(await isActive(tx, TABLES[type], id))) throw new NotFoundError("That record isn't here.");
    const rows = await tx
      .select({
        id: auditLog.id,
        action: auditLog.action,
        actorId: auditLog.actorId,
        actorName: sql<string | null>`coalesce(nullif(${users.fullName}, ''), ${users.email})`,
        oldValues: auditLog.oldValues,
        newValues: auditLog.newValues,
        at: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(
        and(
          eq(auditLog.workspaceId, actor.workspaceId),
          eq(auditLog.entityType, type),
          eq(auditLog.entityId, id),
        ),
      )
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(HISTORY_LIMIT);

    const markers = rows.filter((r) => r.action === `${type}.undone`);
    const undone = undoneIds(markers);
    const byId = new Map(rows.map((r) => [r.id, r]));
    // An undo writes the update that puts the values back and a marker, in one transaction (same
    // time, same person). Show them as one entry: the marker, with the update's changes.
    // Rows are newest first, so that update is the nearest one after the marker in the list.
    const folded = new Map<string, (typeof rows)[number]>();
    rows.forEach((marker, index) => {
      if (marker.action !== `${type}.undone`) return;
      const update = rows
        .slice(index + 1)
        .find(
          (r) =>
            r.action === `${type}.updated` &&
            r.actorId === marker.actorId &&
            r.at.getTime() === marker.at.getTime(),
        );
      if (update) folded.set(marker.id, update);
    });
    const hidden = new Set([...folded.values()].map((r) => r.id));

    const entries: HistoryEntry[] = rows
      .filter((r) => !hidden.has(r.id))
      .map((r) => {
        const verb = r.action.slice(r.action.indexOf(".") + 1);
        const source = folded.get(r.id) ?? r;
        const changes =
          verb === "created" || verb === "archived"
            ? []
            : changesOf(source.oldValues, source.newValues);
        const undoOf = asObject(r.newValues).undoOf;
        return {
          id: r.id,
          verb,
          actorName: r.actorName,
          at: r.at,
          changes,
          undoable: verb === "updated" && !undone.has(r.id) && undoPlan(type, changes) !== null,
          undone: undone.has(r.id),
          undidChangeAt:
            verb === "undone" && typeof undoOf === "string" ? (byId.get(undoOf)?.at ?? null) : null,
        };
      });
    return { entries, names: await namesFor(tx, entries) };
  });
}

/**
 * Undoes one update (task 5.7): its fields go back to what they were, through the type's own
 * update service, so the same rules and the clash check (task 5.3) apply. If someone has changed
 * one of those fields since, nothing is saved and the clash says who. The undo is logged.
 */
export async function undoChange(db: Db, actor: Member, input: unknown): Promise<SavedRecord> {
  assertCan(actor, "records.update");
  const { auditId } = undoInput.parse(input);
  // One transaction for the checks, the update and the log entry. Each step runs as the actor.
  return db.transaction(async (tx) => {
    const { type, recordId, plan } = await asActor(tx, actor, async (t) => {
      const [entry] = await t
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.id, auditId), eq(auditLog.workspaceId, actor.workspaceId)));
      const kind = entry?.entityType ?? "";
      if (!entry?.entityId || !isListType(kind) || entry.action !== `${kind}.updated`) {
        throw new NotFoundError("That change isn't here.");
      }
      const [already] = await t
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.workspaceId, actor.workspaceId),
            eq(auditLog.action, `${kind}.undone`),
            sql`${auditLog.newValues} ->> 'undoOf' = ${auditId}`,
          ),
        );
      if (already) throw new ConflictError("That change has already been undone.");
      const steps = undoPlan(kind, changesOf(entry.oldValues, entry.newValues));
      if (!steps) throw new ValidationError("That change can't be undone here.");
      return { type: kind, recordId: entry.entityId, plan: steps };
    });
    const saved = await updateRecord(tx, actor, {
      type,
      data: { id: recordId, ...plan.input, expected: plan.expected },
    });
    await asActor(tx, actor, (t) =>
      recordAudit(t, {
        workspaceId: actor.workspaceId,
        actorId: actor.userId,
        action: `${type}.undone`,
        entityType: type,
        entityId: recordId,
        newValues: { undoOf: auditId },
      }),
    );
    return saved;
  });
}
