import { newId, notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, gt, inArray, or, sql, type SQL } from "drizzle-orm";
import { fieldDefinitionsFor } from "../custom-fields/definitions.ts";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { emailFields, phoneFields } from "../normalize/record-fields.ts";
import { assertCan, can } from "../permissions/permissions.ts";
import type { FileStore } from "../providers/file-store.ts";
import { IMPORT_JOB, importJobData, type ImportJobData, type JobQueue } from "../providers/jobs.ts";
import { asActor, auditValues, created, found, saveChanges } from "../records/shared.ts";
import { workspaceCountry } from "../records/shared.ts";
import { cleanCustomFields, type FieldDefinitionInfo } from "../schemas/custom-fields.ts";
import { importById, importRun, type ImportTarget } from "../schemas/imports.ts";
import { assertAssignable } from "../records/assign.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { lockUnrunImport, summaryColumns, type ImportSummary } from "./imports.ts";
import { parseSheet } from "./parse.ts";
import {
  changedKeys,
  describeChanges,
  newRecordProblems,
  prepareRow,
  type CurrentRecord,
  type ImportValueKey,
  type ImportValues,
  type PreparedRow,
  type RowContext,
} from "./rows.ts";

// Checking an import against what's already in the workspace (each row becomes new, update, skip
// or error), then running it (task 4.6). Rows are matched by normalised email, then E.164 phone.

const { accounts, auditLog, contacts, imports, importRows, leads } = schema;
type ImportRow = typeof importRows.$inferInsert;
type Action = NonNullable<ImportRow["action"]>;

/** Rows handled per query and per transaction. */
const BATCH = 1000;

interface Match {
  id: string;
  current: CurrentRecord;
  converted: boolean;
  /** Someone else's record the importer can't see (task 5.2): skipped, never duplicated. */
  hidden?: boolean;
}

const UNSEEN: Omit<CurrentRecord, "emailNormalized" | "phoneE164"> = {
  firstName: "",
  lastName: "",
  title: null,
  email: null,
  phoneRaw: null,
  phoneCountry: null,
  customFields: {},
  companyName: null,
};

/** A text[] parameter, passed as JSON so any number of values is one parameter. */
const textArray = (values: string[]) =>
  sql`(select coalesce(array_agg(v), '{}') from jsonb_array_elements_text(${JSON.stringify(values)}::jsonb) v)`;

/** Existing records with any of these emails or phones; the oldest wins when there are several. */
async function findMatches(
  tx: Transaction,
  workspaceId: string,
  target: ImportTarget,
  emails: string[],
  phones: string[],
): Promise<{ byEmail: Map<string, Match>; byPhone: Map<string, Match> }> {
  const byEmail = new Map<string, Match>();
  const byPhone = new Map<string, Match>();
  if (!emails.length && !phones.length) return { byEmail, byPhone };
  const add = (match: Match) => {
    const { emailNormalized, phoneE164 } = match.current;
    if (emailNormalized && !byEmail.has(emailNormalized)) byEmail.set(emailNormalized, match);
    if (phoneE164 && !byPhone.has(phoneE164)) byPhone.set(phoneE164, match);
  };
  const any = (email: SQL, phone: SQL) =>
    or(
      emails.length ? inArray(email, emails) : undefined,
      phones.length ? inArray(phone, phones) : undefined,
    );
  if (target === "lead") {
    const rows = await tx
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, workspaceId),
          notArchived(leads),
          any(sql`${leads.emailNormalized}`, sql`${leads.phoneE164}`),
        ),
      )
      .orderBy(asc(leads.createdAt));
    for (const row of rows)
      add({ id: row.id, current: row, converted: row.status === "converted" });
  } else {
    const rows = await tx
      .select({ contact: contacts, companyName: accounts.name })
      .from(contacts)
      .leftJoin(accounts, eq(accounts.id, contacts.accountId))
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          notArchived(contacts),
          any(sql`${contacts.emailNormalized}`, sql`${contacts.phoneE164}`),
        ),
      )
      .orderBy(asc(contacts.createdAt));
    for (const { contact, companyName } of rows) {
      add({ id: contact.id, current: { ...contact, companyName }, converted: false });
    }
  }
  // Then the people the importer can't see, so they're skipped rather than added again.
  const unseen = await tx.execute<{
    id: string;
    email_normalized: string | null;
    phone_e164: string | null;
  }>(
    sql`select id, email_normalized, phone_e164
        from app.unseen_matches(${workspaceId}::uuid, ${target}, ${textArray(emails)}, ${textArray(phones)})
        order by created_at`,
  );
  for (const row of unseen) {
    add({
      id: row.id,
      current: { ...UNSEEN, emailNormalized: row.email_normalized, phoneE164: row.phone_e164 },
      converted: false,
      hidden: true,
    });
  }
  return { byEmail, byPhone };
}

const matchFor = (
  row: { email: string | null; phone: string | null },
  found: { byEmail: Map<string, Match>; byPhone: Map<string, Match> },
) =>
  (row.email ? found.byEmail.get(row.email) : undefined) ??
  (row.phone ? found.byPhone.get(row.phone) : undefined);

const noun = (target: ImportTarget) => (target === "lead" ? "lead" : "contact");

async function importContext(tx: Transaction, actor: Member, id: string) {
  const current = await lockUnrunImport(tx, id);
  if (!current.target || Object.keys(current.mapping).length === 0) {
    throw new ValidationError("Choose where each column goes before checking the rows.");
  }
  const target = current.target;
  const custom = await fieldDefinitionsFor(tx, actor.workspaceId, target);
  const context: RowContext = {
    target,
    mapping: current.mapping,
    headers: current.headers,
    custom,
    country: await workspaceCountry(tx, actor.workspaceId),
  };
  return { current, target, custom, context };
}

/** Counts of each action for an import's rows. */
async function countActions(tx: Transaction, importId: string) {
  const rows = await tx
    .select({ action: importRows.action, n: sql<number>`count(*)::int` })
    .from(importRows)
    .where(eq(importRows.importId, importId))
    .groupBy(importRows.action);
  const counts = { new: 0, update: 0, skip: 0, error: 0 };
  for (const { action, n } of rows) if (action) counts[action] = n;
  return counts;
}

/**
 * Reads the sheet through its mapping and decides what each row does: a new record, an update to
 * the record with the same email or phone (only when something would change), a skip (nothing
 * new, already earlier in the sheet, or a converted lead), or an error a person must fix. Nothing
 * is saved to records; the import becomes `ready`. Checking again replaces the previous check.
 */
export async function checkImport(
  db: Db,
  actor: Member,
  input: unknown,
  store: FileStore,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { id } = importById.parse(input);
  return asActor(db, actor, async (tx) => {
    const { current, target, custom, context } = await importContext(tx, actor, id);
    const bytes = await store.get(current.storagePath);
    const table = await parseSheet(bytes, current.tab ? { tab: current.tab } : {});
    await tx.delete(importRows).where(eq(importRows.importId, id));

    const seenEmail = new Map<string, number>();
    const seenPhone = new Map<string, number>();
    for (let start = 0; start < table.rows.length; start += BATCH) {
      const chunk = table.rows.slice(start, start + BATCH);
      const prepared = chunk.map((row) => prepareRow(row.cells, context));
      const found = await findMatches(
        tx,
        actor.workspaceId,
        target,
        [...new Set(prepared.flatMap((p) => (p.email ? [p.email] : [])))],
        [...new Set(prepared.flatMap((p) => (p.phone ? [p.phone] : [])))],
      );
      const rows: ImportRow[] = chunk.map((sheetRow, i) => {
        const row = prepared[i] ?? { values: {}, errors: [], email: null, phone: null };
        const decided = decide(row, sheetRow.row);
        return {
          ...created(actor),
          importId: id,
          rowNumber: sheetRow.row,
          cells: sheetRow.cells,
          values: row.values as Record<string, unknown>,
          ...decided,
        };
      });
      await tx.insert(importRows).values(rows);

      function decide(
        row: PreparedRow,
        rowNumber: number,
      ): Partial<ImportRow> & { action: Action } {
        if (row.errors.length) return { action: "error", errors: row.errors };
        const earlier =
          (row.email ? seenEmail.get(row.email) : undefined) ??
          (row.phone ? seenPhone.get(row.phone) : undefined);
        if (row.email && !seenEmail.has(row.email)) seenEmail.set(row.email, rowNumber);
        if (row.phone && !seenPhone.has(row.phone)) seenPhone.set(row.phone, rowNumber);
        if (earlier !== undefined) {
          return { action: "skip", note: `The same person as row ${String(earlier)}.` };
        }
        const match = matchFor(row, found);
        if (match?.hidden) {
          return {
            action: "skip",
            note: `Already in Leadline as someone else's ${noun(target)}, which you can't see.`,
          };
        }
        if (match) {
          const ref = { recordType: target, recordId: match.id };
          if (match.converted) {
            return { action: "skip", ...ref, note: "This lead was converted to a contact." };
          }
          const changes = changedKeys(row.values, match.current, context);
          return changes.length
            ? { action: "update", ...ref, note: `Updates ${describeChanges(changes)}.` }
            : { action: "skip", ...ref, note: `Nothing new for this ${noun(target)}.` };
        }
        const problems = newRecordProblems(row.values, target, custom);
        return problems.length ? { action: "error", errors: problems } : { action: "new" };
      }
    }

    const [row] = await tx
      .update(imports)
      .set({
        status: "ready",
        headers: table.headers,
        totalRows: table.rows.length,
        processedRows: 0,
        counts: await countActions(tx, id),
        failure: null,
        updatedBy: actor.userId,
        version: sql`${imports.version} + 1`,
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    return found(row, "import");
  });
}

// --- Running -----------------------------------------------------------------------------------

/** A row's values as the check stored them (see `prepareRow`). */
const storedValues = (values: Record<string, unknown> | null): ImportValues => values ?? {};

interface RunContext {
  actor: Member;
  /** Who gets the next new record (task 5.1): the importer, one person, or the next in turn. */
  ownerFor: () => string;
  target: ImportTarget;
  custom: readonly FieldDefinitionInfo[];
  country: string;
}

/** A contact's company by name: the existing one (any case), else a new one. */
async function companyIds(
  tx: Transaction,
  { actor }: RunContext,
  names: string[],
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const wanted = [...new Set(names.map((n) => n.toLowerCase()))];
  if (!wanted.length) return ids;
  const existing = await tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(
      and(
        eq(accounts.workspaceId, actor.workspaceId),
        notArchived(accounts),
        inArray(sql`lower(${accounts.name})`, wanted),
      ),
    )
    .orderBy(asc(accounts.createdAt));
  for (const a of existing) if (!ids.has(a.name.toLowerCase())) ids.set(a.name.toLowerCase(), a.id);
  const missing = new Map<string, string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!ids.has(key) && !missing.has(key)) missing.set(key, name);
  }
  if (missing.size) {
    const added = await tx
      .insert(accounts)
      .values(
        [...missing.values()].map((name) => ({
          ...created(actor),
          ownerId: actor.userId,
          id: newId(),
          name,
        })),
      )
      .returning();
    await auditMany(tx, actor, "account", added);
    for (const a of added) ids.set(a.name.toLowerCase(), a.id);
  }
  return ids;
}

async function auditMany(
  tx: Transaction,
  actor: Member,
  entityType: string,
  rows: ({ id: string } & Record<string, unknown>)[],
) {
  if (!rows.length) return;
  await tx.insert(auditLog).values(
    rows.map((row) => ({
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: `${entityType}.created`,
      entityType,
      entityId: row.id,
      newValues: auditValues(row),
    })),
  );
}

/** The record columns for a row's values (only the ones it has), for a new record or a patch. */
function recordColumns(
  values: ImportValues,
  run: RunContext,
  keys: readonly ImportValueKey[],
  existing: { phoneCountry: string | null; customFields: Record<string, unknown> } | null,
  companyId: string | null,
): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  for (const key of keys) {
    switch (key) {
      case "email":
        Object.assign(set, emailFields(values.email));
        break;
      case "phone":
        Object.assign(set, phoneFields(values.phone, existing?.phoneCountry, run.country));
        break;
      case "customFields":
        set.customFields = cleanCustomFields(
          run.custom,
          values.customFields,
          existing?.customFields ?? {},
          existing === null,
        ).values;
        break;
      case "companyName":
        if (run.target === "lead") set.companyName = values.companyName ?? null;
        else set.accountId = companyId;
        break;
      default:
        set[key] = values[key] ?? null;
    }
  }
  return set;
}

interface RowOutcome {
  id: string;
  action: Action;
  recordId: string | null;
  note: string | null;
  previousValues: Record<string, unknown> | null;
  /** For an update: the same columns as the import set them, so undo can tell later edits. */
  appliedValues: Record<string, unknown> | null;
}

/** Creates the records for new rows, in one insert. */
async function createRecords(
  tx: Transaction,
  run: RunContext,
  rows: { id: string; values: ImportValues }[],
  companies: Map<string, string>,
): Promise<RowOutcome[]> {
  if (!rows.length) return [];
  const keysOf = (v: ImportValues) => Object.keys(v) as ImportValueKey[];
  const base = (v: ImportValues) => ({
    ...created(run.actor),
    ownerId: run.ownerFor(),
    id: newId(),
    firstName: v.firstName ?? "",
    lastName: v.lastName ?? "",
    customFields: {},
    ...recordColumns(
      v,
      run,
      keysOf(v),
      null,
      v.companyName ? (companies.get(v.companyName.toLowerCase()) ?? null) : null,
    ),
  });
  const added =
    run.target === "lead"
      ? await tx
          .insert(leads)
          .values(rows.map((r) => base(r.values) as typeof leads.$inferInsert))
          .returning()
      : await tx
          .insert(contacts)
          .values(rows.map((r) => base(r.values) as typeof contacts.$inferInsert))
          .returning();
  await auditMany(tx, run.actor, run.target, added);
  return rows.map((r, i) => ({
    id: r.id,
    action: "new",
    recordId: added[i]?.id ?? null,
    note: null,
    previousValues: null,
    appliedValues: null,
  }));
}

/** Updates one matched record with the row's changed values, keeping what they were. */
async function updateRecord(
  tx: Transaction,
  run: RunContext,
  row: { id: string; values: ImportValues; recordId: string },
  companies: Map<string, string>,
): Promise<RowOutcome> {
  const skip = (note: string): RowOutcome => ({
    id: row.id,
    action: "skip",
    recordId: row.recordId,
    note,
    previousValues: null,
    appliedValues: null,
  });
  const table = run.target === "lead" ? leads : contacts;
  const [locked] = await tx
    .select()
    .from(table)
    .where(and(eq(table.id, row.recordId), notArchived(table)))
    .for("update");
  if (!locked) return skip(`The ${noun(run.target)} was archived before the import ran.`);
  let companyName: string | null = "companyName" in locked ? locked.companyName : null;
  if (run.target === "contact" && "accountId" in locked && locked.accountId) {
    const [account] = await tx
      .select({ name: accounts.name })
      .from(accounts)
      .where(eq(accounts.id, locked.accountId));
    companyName = account?.name ?? null;
  }
  const current: CurrentRecord = { ...locked, companyName };
  const keys = changedKeys(row.values, current, run);
  if (!keys.length) return skip(`Nothing new for this ${noun(run.target)}.`);
  const companyId = row.values.companyName
    ? (companies.get(row.values.companyName.toLowerCase()) ?? null)
    : null;
  const patch = recordColumns(row.values, run, keys, locked, companyId);
  const before = locked as unknown as Record<string, unknown>;
  const previousValues = Object.fromEntries(Object.keys(patch).map((c) => [c, before[c] ?? null]));
  await saveChanges(tx, run.actor, run.target, locked, patch, (set) =>
    run.target === "lead"
      ? tx.update(leads).set(set).where(eq(leads.id, row.recordId)).returning()
      : tx.update(contacts).set(set).where(eq(contacts.id, row.recordId)).returning(),
  );
  return {
    id: row.id,
    action: "update",
    recordId: row.recordId,
    note: `Updated ${describeChanges(keys)}.`,
    previousValues,
    appliedValues: patch,
  };
}

/** Records each row's outcome in one statement. */
async function saveOutcomes(tx: Transaction, target: ImportTarget, outcomes: RowOutcome[]) {
  if (!outcomes.length) return;
  const json = JSON.stringify(
    outcomes.map((o) => ({
      id: o.id,
      action: o.action,
      record_id: o.recordId,
      note: o.note,
      previous_values: o.previousValues,
      applied_values: o.appliedValues,
    })),
  );
  await tx.execute(sql`
    update ${importRows} r
    set action = v.action::import_row_action,
        record_type = ${target}::record_type,
        record_id = v.record_id,
        note = coalesce(v.note, r.note),
        previous_values = v.previous_values,
        applied_values = v.applied_values,
        updated_at = now()
    from jsonb_to_recordset(${json}::jsonb)
      as v(id uuid, action text, record_id uuid, note text, previous_values jsonb,
           applied_values jsonb)
    where r.id = v.id
  `);
}

/** One batch of rows after `after` (a row number): writes its records, returns the last row. */
async function runBatch(
  db: Db,
  run: RunContext,
  importId: string,
  after: number,
): Promise<number | null> {
  return asActor(db, run.actor, async (tx) => {
    const rows = await tx
      .select({
        id: importRows.id,
        rowNumber: importRows.rowNumber,
        action: importRows.action,
        values: importRows.values,
        recordId: importRows.recordId,
      })
      .from(importRows)
      .where(and(eq(importRows.importId, importId), gt(importRows.rowNumber, after)))
      .orderBy(asc(importRows.rowNumber))
      .limit(BATCH);
    const last = rows.at(-1);
    if (!last) return null;

    const all = rows
      .filter((r) => r.action === "new" || r.action === "update")
      .map((r) => ({ id: r.id, values: storedValues(r.values), recordId: r.recordId }));
    /** Rows that turned out to be someone else's record the importer can't see. */
    const hidden = new Set<string>();
    // Someone may have added the same person since the check: update them instead.
    const fresh = all
      .filter((w) => !w.recordId)
      .map((w) => ({
        work: w,
        email: emailFields(w.values.email).emailNormalized,
        phone: w.values.phone ? phoneFields(w.values.phone, null, run.country).phoneE164 : null,
      }));
    if (fresh.length) {
      const found = await findMatches(
        tx,
        run.actor.workspaceId,
        run.target,
        fresh.flatMap((f) => (f.email ? [f.email] : [])),
        fresh.flatMap((f) => (f.phone ? [f.phone] : [])),
      );
      for (const f of fresh) {
        const match = matchFor(f, found);
        if (match?.hidden) hidden.add(f.work.id);
        else f.work.recordId = match?.id ?? null;
      }
    }

    const work = all.filter((w) => !hidden.has(w.id));
    const companies =
      run.target === "contact"
        ? await companyIds(
            tx,
            run,
            work.flatMap((w) => (w.values.companyName ? [w.values.companyName] : [])),
          )
        : new Map<string, string>();
    const outcomes = await createRecords(
      tx,
      run,
      work.filter((w) => !w.recordId),
      companies,
    );
    for (const w of work) {
      if (w.recordId) {
        outcomes.push(await updateRecord(tx, run, { ...w, recordId: w.recordId }, companies));
      }
    }
    for (const id of hidden) {
      outcomes.push({
        id,
        action: "skip",
        recordId: null,
        note: `Already in Leadline as someone else's ${noun(run.target)}, which you can't see.`,
        previousValues: null,
        appliedValues: null,
      });
    }
    await saveOutcomes(tx, run.target, outcomes);
    await tx
      .update(imports)
      .set({ processedRows: sql`${imports.processedRows} + ${rows.length}` })
      .where(eq(imports.id, importId));
    return last.rowNumber;
  });
}

/**
 * Runs a checked import: creates a record for each new row and updates the matched record for
 * each update, a batch at a time, keeping updated fields' old values so it can be undone. Rows
 * that turn out to have nothing new by then are skipped. Ends `done`, or `failed` with a reason.
 */
export async function runImport(db: Db, actor: Member, input: unknown): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { id } = importById.parse(input);
  const run = await asActor(db, actor, async (tx) => {
    const [current] = await tx.select().from(imports).where(eq(imports.id, id)).for("update");
    if (!current) throw new NotFoundError("That import isn't here.");
    if ((current.status !== "ready" && current.status !== "queued") || !current.target) {
      throw new ConflictError(
        current.status === "uploaded"
          ? "Check the rows before importing them."
          : "This import has already run.",
      );
    }
    await tx
      .update(imports)
      .set({ status: "running", startedAt: new Date(), processedRows: 0, updatedBy: actor.userId })
      .where(eq(imports.id, id));
    // Only people still in the workspace get records; anyone who left is skipped.
    const { mode, userIds } = current.assignment;
    const stillHere = userIds.length
      ? (
          await tx
            .select({ userId: schema.memberships.userId })
            .from(schema.memberships)
            .where(
              and(
                eq(schema.memberships.workspaceId, actor.workspaceId),
                inArray(schema.memberships.userId, userIds),
              ),
            )
        ).map((m) => m.userId)
      : [];
    const owners = mode === "me" ? [] : userIds.filter((u) => stillHere.includes(u));
    let turn = 0;
    return {
      actor,
      ownerFor: () => {
        const owner = owners.length ? owners[turn % owners.length] : undefined;
        turn += 1;
        return owner ?? actor.userId;
      },
      target: current.target,
      custom: await fieldDefinitionsFor(tx, actor.workspaceId, current.target),
      country: await workspaceCountry(tx, actor.workspaceId),
    } satisfies RunContext;
  });

  try {
    let after: number | null = 0;
    while (after !== null) after = await runBatch(db, run, id, after);
  } catch (error) {
    await asActor(db, actor, (tx) =>
      tx
        .update(imports)
        .set({
          status: "failed",
          failure: "The import stopped part way. The rows already imported are kept.",
          finishedAt: new Date(),
        })
        .where(eq(imports.id, id)),
    );
    throw error;
  }

  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .update(imports)
      .set({
        status: "done",
        counts: await countActions(tx, id),
        finishedAt: new Date(),
        version: sql`${imports.version} + 1`,
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    return found(row, "import");
  });
}

// --- As a background job (task 4.8) ------------------------------------------------------------

/**
 * Confirms a checked import: marks it queued and sends the job that runs it. Only a `ready`
 * import can be queued, so it can't be started twice.
 */
export async function queueImport(
  db: Db,
  actor: Member,
  input: unknown,
  queue: JobQueue,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { id, assign } = importRun.parse(input);
  const queued = await asActor(db, actor, async (tx) => {
    if (assign) await assertAssignable(tx, actor, assign.userIds);
    const [current] = await tx.select().from(imports).where(eq(imports.id, id)).for("update");
    if (!current) throw new NotFoundError("That import isn't here.");
    if (current.status !== "ready") {
      throw new ConflictError(
        current.status === "uploaded"
          ? "Check the rows before importing them."
          : "This import has already started.",
      );
    }
    const [row] = await tx
      .update(imports)
      .set({
        status: "queued",
        processedRows: 0,
        updatedBy: actor.userId,
        ...(assign ? { assignment: assign } : {}),
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    return found(row, "import");
  });
  // Sent after the commit: the job must find the import queued. If sending fails, it's ready again.
  try {
    await queue.send(IMPORT_JOB, { importId: id, userId: actor.userId } satisfies ImportJobData);
  } catch (error) {
    await asActor(db, actor, (tx) =>
      tx
        .update(imports)
        .set({ status: "ready" })
        .where(and(eq(imports.id, id), eq(imports.status, "queued"))),
    );
    throw error;
  }
  return queued;
}

/**
 * The job: runs a queued import as the person who confirmed it. If they can no longer import
 * (removed, or their role changed), it fails with a reason instead.
 */
export async function runQueuedImport(db: Db, input: unknown): Promise<void> {
  const data = importJobData.parse(input);
  const actor = await findMember(db, data.userId);
  if (!actor || !can(actor.role, "imports.manage")) {
    await db
      .update(imports)
      .set({
        status: "failed",
        failure: "The person who started this import can no longer import, so it didn't run.",
        finishedAt: new Date(),
      })
      .where(and(eq(imports.id, data.importId), eq(imports.status, "queued")));
    return;
  }
  await runImport(db, actor, { id: data.importId });
}
