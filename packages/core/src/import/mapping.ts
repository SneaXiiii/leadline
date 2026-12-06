import { newId, schema, type Db, type Transaction } from "@leadline/db";
import { and, eq, sql } from "drizzle-orm";
import { fieldDefinitionsFor } from "../custom-fields/definitions.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, found } from "../records/shared.ts";
import { importMappingSave, importMappingSuggest, type ImportTarget } from "../schemas/imports.ts";
import type { Member } from "../workspaces/membership.ts";
import {
  checkMapping,
  guessMapping,
  headersKey,
  importFields,
  type ImportField,
} from "./columns.ts";
import { lockUnrunImport, summaryColumns, type ImportSummary } from "./imports.ts";

const { imports, importMappings } = schema;

export interface MappingSuggestion {
  target: ImportTarget;
  /** Column header → field key, for the columns to import. */
  mapping: Record<string, string>;
  /**
   * Where the mapping came from: chosen for this import already, saved from an earlier sheet with
   * the same columns, or guessed from the column names.
   */
  from: "this-import" | "saved" | "guess";
  /** The fields each column can go into, for `target`. */
  fields: ImportField[];
}

async function fieldsFor(tx: Transaction, workspaceId: string, target: ImportTarget) {
  const custom = await fieldDefinitionsFor(tx, workspaceId, target);
  return { custom, fields: importFields(target, custom) };
}

/** The saved mapping for a set of headers, re-keyed onto this sheet's own column names. */
async function savedMapping(tx: Transaction, workspaceId: string, headers: readonly string[]) {
  const [saved] = await tx
    .select()
    .from(importMappings)
    .where(
      and(
        eq(importMappings.workspaceId, workspaceId),
        eq(importMappings.headersKey, headersKey(headers)),
      ),
    );
  if (!saved) return null;
  // Same key means the same tidied headers in the same order, so columns line up by position.
  const mapping: Record<string, string> = {};
  saved.headers.forEach((header, i) => {
    const key = saved.mapping[header];
    const current = headers[i];
    if (key !== undefined && current !== undefined) mapping[current] = key;
  });
  return { target: saved.target, mapping };
}

/** Keeps only the columns whose field still exists (a custom field may have been removed). */
const stillValid = (mapping: Record<string, string>, fields: readonly ImportField[]) => {
  const keys = new Set(fields.map((f) => f.key));
  return Object.fromEntries(Object.entries(mapping).filter(([, key]) => keys.has(key)));
};

/**
 * The mapping to start the mapping step from: the one already chosen for this import, else the
 * one saved for a sheet with the same columns, else a guess from the column names. Without a
 * `target`, the saved one's target is used (leads when there's none).
 */
export async function importMappingSuggestion(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<MappingSuggestion> {
  assertCan(actor, "imports.manage");
  const { id, target: asked } = importMappingSuggest.parse(input);
  return asActor(db, actor, async (tx) => {
    const [row] = await tx.select().from(imports).where(eq(imports.id, id));
    const current = found(row, "import");
    const saved = await savedMapping(tx, actor.workspaceId, current.headers);
    const target = asked ?? current.target ?? saved?.target ?? "lead";
    const { custom, fields } = await fieldsFor(tx, actor.workspaceId, target);
    if (current.target === target && Object.keys(current.mapping).length > 0) {
      return { target, mapping: stillValid(current.mapping, fields), from: "this-import", fields };
    }
    if (saved?.target === target) {
      return { target, mapping: stillValid(saved.mapping, fields), from: "saved", fields };
    }
    return {
      target,
      mapping: guessMapping(current.headers, target, custom),
      from: "guess",
      fields,
    };
  });
}

/**
 * Saves the mapping for this import and remembers it for the next sheet with the same columns.
 * Changing the mapping means the rows must be checked again.
 */
export async function saveImportMapping(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { id, target, mapping: chosen } = importMappingSave.parse(input);
  return asActor(db, actor, async (tx) => {
    const current = await lockUnrunImport(tx, id);
    const { fields } = await fieldsFor(tx, actor.workspaceId, target);
    const mapping = checkMapping(target, chosen, current.headers, fields);
    const [row] = await tx
      .update(imports)
      .set({
        target,
        mapping,
        status: "uploaded",
        updatedBy: actor.userId,
        version: sql`${imports.version} + 1`,
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    await tx
      .insert(importMappings)
      .values({
        id: newId(),
        workspaceId: actor.workspaceId,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        headersKey: headersKey(current.headers),
        headers: current.headers,
        target,
        mapping,
      })
      .onConflictDoUpdate({
        target: [importMappings.workspaceId, importMappings.headersKey],
        set: {
          headers: current.headers,
          target,
          mapping,
          updatedBy: actor.userId,
          updatedAt: new Date(),
          version: sql`${importMappings.version} + 1`,
        },
      });
    return found(row, "import");
  });
}
