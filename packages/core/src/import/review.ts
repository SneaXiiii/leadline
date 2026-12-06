import { schema, type Db } from "@leadline/db";
import { and, asc, eq, gt } from "drizzle-orm";
import { assertCan } from "../permissions/permissions.ts";
import { asActor } from "../records/shared.ts";
import { importRowsQuery, type ImportRowAction } from "../schemas/imports.ts";
import type { Member } from "../workspaces/membership.ts";
import type { ImportValues, RowProblem } from "./rows.ts";

const { importRows } = schema;

/** One row of a checked import, for the review screen (task 4.7). */
export interface ImportRowView {
  rowNumber: number;
  action: ImportRowAction | null;
  /** The row's values after mapping and cleaning. */
  values: ImportValues;
  errors: RowProblem[];
  /** Why it's skipped, or what an update changes. */
  note: string | null;
  recordId: string | null;
}

export interface ImportRowsPage {
  rows: ImportRowView[];
  /** Pass as `cursor` for the next page; null on the last page. */
  nextCursor: number | null;
}

/** A page of an import's rows in sheet order, optionally only one kind (new, update, …). */
export async function listImportRows(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<ImportRowsPage> {
  assertCan(actor, "records.read");
  const { id, action, cursor, limit } = importRowsQuery.parse(input);
  return asActor(db, actor, async (tx) => {
    const rows = await tx
      .select({
        rowNumber: importRows.rowNumber,
        action: importRows.action,
        values: importRows.values,
        errors: importRows.errors,
        note: importRows.note,
        recordId: importRows.recordId,
      })
      .from(importRows)
      .where(
        and(
          eq(importRows.importId, id),
          action ? eq(importRows.action, action) : undefined,
          cursor ? gt(importRows.rowNumber, cursor) : undefined,
        ),
      )
      .orderBy(asc(importRows.rowNumber))
      .limit(limit + 1);
    const page = rows.slice(0, limit).map((row) => ({ ...row, values: viewValues(row.values) }));
    return {
      rows: page,
      nextCursor: rows.length > limit ? (page.at(-1)?.rowNumber ?? null) : null,
    };
  });
}

const viewValues = (values: Record<string, unknown> | null): ImportValues => values ?? {};
