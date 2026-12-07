import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { ConflictError, NotFoundError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, found, saveChanges } from "../records/shared.ts";
import { importById, type ImportTarget } from "../schemas/imports.ts";
import type { Member } from "../workspaces/membership.ts";
import { summaryColumns, type ImportSummary } from "./imports.ts";

// Undoing an import (task 4.8): the records it added are archived, and the fields it changed are
// put back, but only where they still hold what the import set: a later edit is kept.

const { auditLog, contacts, imports, importRows, leads } = schema;

/** Rows handled per transaction. */
const BATCH = 1000;

export interface UndoResult {
  import: ImportSummary;
  /** Records the import added, now archived. */
  archived: number;
  /** Records whose changed fields were put back. */
  restored: number;
  /** Fields left as they are because someone changed them after the import. */
  keptEdits: number;
}

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Archives the records some new rows added, with an audit entry each. */
async function archiveAdded(
  tx: Transaction,
  actor: Member,
  target: ImportTarget,
  ids: string[],
): Promise<number> {
  if (!ids.length) return 0;
  const table = target === "lead" ? leads : contacts;
  const archived = await tx
    .update(table)
    .set({
      archivedAt: new Date(),
      updatedBy: actor.userId,
      version: sql`${table.version} + 1`,
    })
    .where(and(inArray(table.id, ids), notArchived(table)))
    .returning({ id: table.id, archivedAt: table.archivedAt });
  if (archived.length) {
    await tx.insert(auditLog).values(
      archived.map((row) => ({
        workspaceId: actor.workspaceId,
        actorId: actor.userId,
        action: `${target}.archived`,
        entityType: target,
        entityId: row.id,
        oldValues: { archivedAt: null },
        newValues: { archivedAt: row.archivedAt?.toISOString() ?? null, reason: "import undone" },
      })),
    );
  }
  return archived.length;
}

/** Puts back one updated record's fields that still hold what the import set. */
async function restoreUpdated(
  tx: Transaction,
  actor: Member,
  target: ImportTarget,
  row: {
    recordId: string;
    previousValues: Record<string, unknown>;
    appliedValues: Record<string, unknown>;
  },
): Promise<{ restored: boolean; kept: number }> {
  const table = target === "lead" ? leads : contacts;
  const [locked] = await tx
    .select()
    .from(table)
    .where(and(eq(table.id, row.recordId), notArchived(table)))
    .for("update");
  if (!locked) return { restored: false, kept: 0 };
  const current = locked as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  let kept = 0;
  for (const [column, before] of Object.entries(row.previousValues)) {
    if (sameValue(current[column], row.appliedValues[column])) patch[column] = before;
    else kept += 1;
  }
  if (!Object.keys(patch).length) return { restored: false, kept };
  await saveChanges(tx, actor, target, locked, patch, (set) =>
    target === "lead"
      ? tx.update(leads).set(set).where(eq(leads.id, row.recordId)).returning()
      : tx.update(contacts).set(set).where(eq(contacts.id, row.recordId)).returning(),
  );
  return { restored: true, kept };
}

/** Undoes a finished (or failed part way) import. It can be undone once. */
export async function undoImport(db: Db, actor: Member, input: unknown): Promise<UndoResult> {
  assertCan(actor, "imports.manage");
  const { id } = importById.parse(input);
  const target = await asActor(db, actor, async (tx) => {
    const [current] = await tx.select().from(imports).where(eq(imports.id, id)).for("update");
    if (!current) throw new NotFoundError("That import isn't here.");
    if ((current.status !== "done" && current.status !== "failed") || !current.target) {
      throw new ConflictError(
        current.status === "undone" || current.status === "undoing"
          ? "This import has already been undone."
          : "Only an import that has run can be undone.",
      );
    }
    await tx
      .update(imports)
      .set({ status: "undoing", updatedBy: actor.userId })
      .where(eq(imports.id, id));
    return current.target;
  });

  const totals = { archived: 0, restored: 0, keptEdits: 0 };
  let after = 0;
  for (;;) {
    const last = await asActor(db, actor, async (tx) => {
      const rows = await tx
        .select({
          rowNumber: importRows.rowNumber,
          action: importRows.action,
          recordId: importRows.recordId,
          previousValues: importRows.previousValues,
          appliedValues: importRows.appliedValues,
        })
        .from(importRows)
        .where(
          and(
            eq(importRows.importId, id),
            gt(importRows.rowNumber, after),
            inArray(importRows.action, ["new", "update"]),
          ),
        )
        .orderBy(asc(importRows.rowNumber))
        .limit(BATCH);
      const added = rows.flatMap((r) => (r.action === "new" && r.recordId ? [r.recordId] : []));
      totals.archived += await archiveAdded(tx, actor, target, added);
      for (const r of rows) {
        if (r.action !== "update" || !r.recordId || !r.previousValues || !r.appliedValues) continue;
        const outcome = await restoreUpdated(tx, actor, target, {
          recordId: r.recordId,
          previousValues: r.previousValues,
          appliedValues: r.appliedValues,
        });
        if (outcome.restored) totals.restored += 1;
        totals.keptEdits += outcome.kept;
      }
      return rows.at(-1)?.rowNumber ?? null;
    });
    if (last === null) break;
    after = last;
  }

  const summary = await asActor(db, actor, async (tx) => {
    const [row] = await tx
      .update(imports)
      .set({
        status: "undone",
        updatedBy: actor.userId,
        version: sql`${imports.version} + 1`,
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    return found(row, "import");
  });
  return { import: summary, ...totals };
}
