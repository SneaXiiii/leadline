import { schema, withUser, type Db, type Transaction } from "@leadline/db";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { recordAudit } from "../audit/record.ts";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors.ts";
import { parseCountry } from "../normalize/contact-points.ts";
import type { Member } from "../workspaces/membership.ts";

type AnyTable = PgTable;

/** Columns that aren't the record's content, so they stay out of audit values. */
const BOOKKEEPING = new Set([
  "id",
  "workspaceId",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "version",
  "archivedAt",
]);

/** A row's content, as stored in the audit log. */
export function auditValues(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !BOOKKEEPING.has(key)));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fields of `patch` that differ from `before`, as old and new values. Null if none. */
export function changedValues(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
): { oldValues: Record<string, unknown>; newValues: Record<string, unknown> } | null {
  const keys = Object.keys(patch).filter((k) => !BOOKKEEPING.has(k) && !same(before[k], patch[k]));
  if (keys.length === 0) return null;
  return {
    oldValues: Object.fromEntries(keys.map((k) => [k, before[k] ?? null])),
    newValues: Object.fromEntries(keys.map((k) => [k, patch[k] ?? null])),
  };
}

/** Refuses an edit made against an older copy of the record. */
export function assertVersion(current: number, expected: number | undefined): void {
  if (expected !== undefined && expected !== current) {
    throw new ConflictError("Someone else changed this first. Reload to see their changes.");
  }
}

export function found<T>(row: T | undefined, what: string): T {
  if (!row) throw new NotFoundError(`That ${what} wasn't found.`);
  return row;
}

/** A country from a form ("PK", "Pakistan"), or a validation error. Blank stays null. */
export function countryCode(value: string | null | undefined, field: string): string | null {
  if (!value) return null;
  const code = parseCountry(value);
  if (!code) {
    throw new ValidationError("Some fields need fixing.", [
      { path: field, message: "Use a country name or 2-letter code." },
    ]);
  }
  return code;
}

export async function workspaceCountry(tx: Transaction, workspaceId: string): Promise<string> {
  const [row] = await tx
    .select({ country: schema.workspaces.defaultCountry })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, workspaceId));
  return row?.country ?? "PK";
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  contacts_has_a_name: "Enter a first or last name.",
  leads_has_a_name: "Enter a name or a company.",
  cases_is_about_someone: "Choose the contact or company this case is about.",
  deals_stage_in_pipeline_fk: "That stage isn't in the deal's pipeline.",
  deals_amount_not_negative: "Amounts can't be negative.",
  saved_views_name_unique: "You already have a view with that name.",
  tasks_callbacks_dont_overlap:
    "There's already a callback with this person at that time. Pick another time.",
};

/**
 * Turns a database refusal into an error a person can act on. Constraints are the last line of
 * defense, so these are rare; the message says what to fix without exposing internals.
 */
export function translateDbError(error: unknown): unknown {
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  const { code, constraint_name: constraint } = (cause ?? {}) as {
    code?: string;
    constraint_name?: string;
  };
  const message = (constraint && CONSTRAINT_MESSAGES[constraint]) ?? undefined;
  switch (code) {
    case "23514": // check_violation
    case "23502": // not_null_violation
      return new ValidationError(message ?? "Some fields need fixing.");
    case "23503": // foreign_key_violation
      return new ValidationError(message ?? "A linked record doesn't exist in this workspace.");
    case "23505": // unique_violation
      return new ConflictError(message ?? "That already exists.");
    case "23P01": // exclusion_violation
      return new ConflictError(message ?? "That clashes with something already booked.");
    case "42501": // insufficient_privilege, including row-level security refusals
      return new ForbiddenError();
    default:
      return error;
  }
}

/** One field someone else changed since the editor opened the record (task 5.3). */
export interface FieldClash {
  /** The input field, e.g. "phone" or "customFields.budget". */
  field: string;
  /** Its value now. */
  theirs: unknown;
  /** For a link (company, contact): the linked record's name, when the editor can see it. */
  theirsLabel: string | null;
  changedBy: string | null;
  /** ISO 8601, UTC. */
  changedAt: string | null;
}

/** The value a form field shows for a stored row ("phone" is the number as typed). */
const formValueOf = (row: Record<string, unknown>, field: string) =>
  row[field === "phone" ? "phoneRaw" : field];

/** Blank, null and missing are the same; everything else compares as trimmed text. */
const sameValue = (a: unknown, b: unknown) => {
  const text = (v: unknown) =>
    v === null || v === undefined ? "" : typeof v === "string" ? v.trim() : JSON.stringify(v);
  return text(a) === text(b);
};

/** The person and time of the last audited change to `column` on a record. */
async function lastChange(
  tx: Transaction,
  entityId: string,
  column: string,
): Promise<{ changedBy: string | null; changedAt: string | null }> {
  const rows = await tx.execute<{ name: string | null; at: string | null }>(sql`
    select coalesce(nullif(u.full_name, ''), u.email) as name,
      to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
    from ${schema.auditLog} a left join ${schema.users} u on u.id = a.actor_id
    where a.entity_id = ${entityId} and a.new_values ? ${column}
    order by a.created_at desc, a.id desc
    limit 1`);
  const [row] = rows;
  return { changedBy: row?.name ?? null, changedAt: row?.at ?? null };
}

/** The name of the record a link field points at; null for other fields or a hidden record. */
async function linkLabel(tx: Transaction, field: string, id: unknown): Promise<string | null> {
  if (typeof id !== "string") return null;
  const query =
    field === "accountId"
      ? sql`select nullif(name, '') as name from ${schema.accounts} where id = ${id}`
      : field === "contactId"
        ? sql`select nullif(btrim(first_name || ' ' || last_name), '') as name from ${schema.contacts}
            where id = ${id}`
        : null;
  if (!query) return null;
  const [row] = await tx.execute<{ name: string | null }>(query);
  return row?.name ?? null;
}

/**
 * Field-level clash check (task 5.3). `expected` holds the changed fields as the editor saw them
 * when they opened the record; if any of those has changed since (in `before`, the locked row),
 * the save is refused with who changed what. Fields the editor didn't change never clash.
 */
export async function assertUnchanged(
  tx: Transaction,
  entityType: string,
  before: { id: string } & Record<string, unknown>,
  expected: Record<string, unknown> | undefined,
): Promise<void> {
  if (!expected) return;
  const clashes: FieldClash[] = [];
  for (const [field, value] of Object.entries(expected)) {
    if (field === "customFields" && value && typeof value === "object") {
      const stored = (before.customFields ?? {}) as Record<string, unknown>;
      for (const [key, expectedValue] of Object.entries(value as Record<string, unknown>)) {
        if (!sameValue(stored[key], expectedValue)) {
          clashes.push({
            field: `customFields.${key}`,
            theirs: stored[key] ?? null,
            theirsLabel: null,
            ...(await lastChange(tx, before.id, "customFields")),
          });
        }
      }
      continue;
    }
    const now = formValueOf(before, field);
    if (!sameValue(now, value)) {
      clashes.push({
        field,
        theirs: now ?? null,
        theirsLabel: await linkLabel(tx, field, now),
        ...(await lastChange(tx, before.id, field === "phone" ? "phoneRaw" : field)),
      });
    }
  }
  if (!clashes.length) return;
  const who = clashes[0]?.changedBy ?? "Someone";
  const what = clashes.map((c) => humanField(c.field)).join(", ");
  throw new ConflictError(`${who} changed ${what} on this ${entityType} after you opened it.`, {
    clashes,
  });
}

/** "phoneCountry" → "phone country"; "customFields.budget_band" → "budget band". */
function humanField(field: string): string {
  const name = field.startsWith("customFields.") ? field.slice("customFields.".length) : field;
  return name
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
}

/** Runs record work as the actor (row-level security applies) and translates DB refusals. */
export async function asActor<T>(
  db: Db,
  actor: Member,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  try {
    return await withUser(db, actor.userId, work);
  } catch (error) {
    throw translateDbError(error);
  }
}

/** Standard columns for a new contact, company, lead, deal or case: `actor` owns it (task 5.1). */
export function owned(actor: Member) {
  return { ...created(actor), ownerId: actor.userId };
}

/** Standard columns for a new row written by `actor`. */
export function created(actor: Member) {
  return { workspaceId: actor.workspaceId, createdBy: actor.userId, updatedBy: actor.userId };
}

/**
 * Saves the fields of `patch` that changed, bumps the version and audits old and new values.
 * Call with the row already locked (SELECT ... FOR UPDATE) as `before`.
 */
export async function saveChanges<Row extends { id: string; version: number }>(
  tx: Transaction,
  actor: Member,
  entityType: string,
  before: Row,
  patch: Record<string, unknown>,
  write: (set: Record<string, unknown>) => Promise<Row[]>,
): Promise<Row> {
  const diff = changedValues(before, patch);
  if (!diff) return before;
  const [row] = await write({ ...patch, updatedBy: actor.userId, version: before.version + 1 });
  await recordAudit(tx, {
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    action: `${entityType}.updated`,
    entityType,
    entityId: before.id,
    ...diff,
  });
  return found(row, entityType);
}

/** Archives (soft-deletes) a locked row and audits it. */
export async function archiveRow(
  tx: Transaction,
  actor: Member,
  entityType: string,
  before: { id: string; version: number },
  write: (set: { archivedAt: Date; updatedBy: string; version: number }) => Promise<unknown>,
): Promise<void> {
  const archivedAt = new Date();
  await write({ archivedAt, updatedBy: actor.userId, version: before.version + 1 });
  await recordAudit(tx, {
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    action: `${entityType}.archived`,
    entityType,
    entityId: before.id,
    oldValues: { archivedAt: null },
    newValues: { archivedAt: archivedAt.toISOString() },
  });
}

/** Audits a newly created row. */
export async function auditCreated(
  tx: Transaction,
  actor: Member,
  entityType: string,
  row: { id: string } & Record<string, unknown>,
): Promise<void> {
  await recordAudit(tx, {
    workspaceId: actor.workspaceId,
    actorId: actor.userId,
    action: `${entityType}.created`,
    entityType,
    entityId: row.id,
    newValues: auditValues(row),
  });
}

/** True if an active (not archived) row with this id exists in the actor's workspace. */
export async function isActive(tx: Transaction, table: AnyTable, id: string): Promise<boolean> {
  const rows = await tx.execute(
    sql`select 1 from ${table} where id = ${id} and archived_at is null limit 1`,
  );
  return rows.length > 0;
}

/** Refuses a link to a record that doesn't exist, is archived, or is in another workspace. */
export async function assertLinkable(
  tx: Transaction,
  table: AnyTable,
  id: string | null | undefined,
  field: string,
  what: string,
): Promise<void> {
  if (!id) return;
  if (!(await isActive(tx, table, id))) {
    throw new ValidationError("Some fields need fixing.", [
      { path: field, message: `That ${what} doesn't exist or was archived.` },
    ]);
  }
}
