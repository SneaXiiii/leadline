import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, max } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import {
  asActor,
  assertVersion,
  auditCreated,
  created,
  found,
  saveChanges,
} from "../records/shared.ts";
import {
  cleanCustomFields,
  fieldDefinitionArchive,
  fieldDefinitionCreate,
  fieldDefinitionList,
  fieldDefinitionUpdate,
  fieldKeyFromLabel,
  type FieldDefinitionInfo,
} from "../schemas/custom-fields.ts";
import type { ListType } from "../schemas/lists.ts";
import type { Member } from "../workspaces/membership.ts";

const { fieldDefinitions } = schema;
export type FieldDefinition = typeof fieldDefinitions.$inferSelect;

export interface FieldDefinitionView extends FieldDefinitionInfo {
  id: string;
  version: number;
  position: number;
}

const view = (row: FieldDefinition): FieldDefinitionView => ({
  id: row.id,
  version: row.version,
  key: row.key,
  label: row.label,
  type: row.type,
  options: row.options,
  required: row.required,
  position: row.position,
});

/** The active custom fields of one record type, in order. Runs inside the caller's transaction. */
export async function fieldDefinitionsFor(
  tx: Transaction,
  workspaceId: string,
  type: ListType,
): Promise<FieldDefinitionView[]> {
  const rows = await tx
    .select()
    .from(fieldDefinitions)
    .where(
      and(
        eq(fieldDefinitions.workspaceId, workspaceId),
        eq(fieldDefinitions.recordType, type),
        notArchived(fieldDefinitions),
      ),
    )
    .orderBy(asc(fieldDefinitions.position), asc(fieldDefinitions.createdAt));
  return rows.map(view);
}

/** The custom fields defined for a record type. Everyone in the workspace sees them. */
export async function listFieldDefinitions(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<FieldDefinitionView[]> {
  assertCan(actor, "records.read");
  const { type } = fieldDefinitionList.parse(input);
  return asActor(db, actor, (tx) => fieldDefinitionsFor(tx, actor.workspaceId, type));
}

/** Adds a custom field. The key comes from the label and stays fixed, even after a rename. */
export async function createFieldDefinition(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<FieldDefinitionView> {
  assertCan(actor, "fields.manage");
  const data = fieldDefinitionCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    const existing = await tx
      .select({ key: fieldDefinitions.key, label: fieldDefinitions.label })
      .from(fieldDefinitions)
      .where(
        and(
          eq(fieldDefinitions.workspaceId, actor.workspaceId),
          eq(fieldDefinitions.recordType, data.recordType),
        ),
      );
    // Archived fields keep their keys: their values are still in the records.
    const taken = new Set(existing.map((f) => f.key));
    const base = fieldKeyFromLabel(data.label);
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base.slice(0, 36)}_${String(n)}`;

    const [last] = await tx
      .select({ position: max(fieldDefinitions.position) })
      .from(fieldDefinitions)
      .where(
        and(
          eq(fieldDefinitions.workspaceId, actor.workspaceId),
          eq(fieldDefinitions.recordType, data.recordType),
        ),
      );
    const [row] = await tx
      .insert(fieldDefinitions)
      .values({
        ...created(actor),
        recordType: data.recordType,
        key,
        label: data.label,
        type: data.type,
        options: data.type === "picklist" ? data.options : [],
        required: data.required,
        position: (last?.position ?? -1) + 1,
      })
      .returning();
    const definition = found(row, "field");
    await auditCreated(tx, actor, "field_definition", definition);
    return view(definition);
  });
}

async function lockDefinition(tx: Transaction, actor: Member, id: string) {
  const [row] = await tx
    .select()
    .from(fieldDefinitions)
    .where(
      and(
        eq(fieldDefinitions.id, id),
        eq(fieldDefinitions.workspaceId, actor.workspaceId),
        notArchived(fieldDefinitions),
      ),
    )
    .for("update");
  return found(row, "field");
}

/** Renames a field, changes its choices, or makes it required. */
export async function updateFieldDefinition(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<FieldDefinitionView> {
  assertCan(actor, "fields.manage");
  const { id, version, ...data } = fieldDefinitionUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockDefinition(tx, actor, id);
    assertVersion(before.version, version);
    if (data.options !== undefined && before.type === "picklist" && data.options.length === 0) {
      throw new ValidationError("Some fields need fixing.", [
        { path: "options", message: "Add at least one choice." },
      ]);
    }
    const patch: Partial<FieldDefinition> = {};
    if (data.label !== undefined) patch.label = data.label;
    if (data.options !== undefined && before.type === "picklist") patch.options = data.options;
    if (data.required !== undefined) patch.required = data.required;
    if (data.position !== undefined) patch.position = data.position;
    const row = await saveChanges(tx, actor, "field_definition", before, patch, (set) =>
      tx.update(fieldDefinitions).set(set).where(eq(fieldDefinitions.id, id)).returning(),
    );
    return view(row);
  });
}

/** Retires a field: it leaves forms, lists and filters; stored values stay in the records. */
export async function archiveFieldDefinition(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "fields.manage");
  const { id } = fieldDefinitionArchive.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockDefinition(tx, actor, id);
    const archivedAt = new Date();
    await tx
      .update(fieldDefinitions)
      .set({ archivedAt, updatedBy: actor.userId, version: before.version + 1 })
      .where(eq(fieldDefinitions.id, id));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "field_definition.archived",
      entityType: "field_definition",
      entityId: id,
      oldValues: { archivedAt: null },
      newValues: { archivedAt: archivedAt.toISOString() },
    });
  });
}

/**
 * Checks a record's custom values against its type's fields and returns what to store, merged
 * into `existing`. Throws ValidationError naming each bad field (`customFields.<key>`).
 */
export async function checkCustomFields(
  tx: Transaction,
  actor: Member,
  type: ListType,
  input: Record<string, unknown> | undefined,
  existing: Record<string, unknown> | null,
): Promise<Record<string, unknown>> {
  const defs = await fieldDefinitionsFor(tx, actor.workspaceId, type);
  const { values, issues } = cleanCustomFields(defs, input, existing ?? {}, existing === null);
  if (issues.length) {
    throw new ValidationError(
      issues.length === 1 && issues[0] ? issues[0].message : "Some fields need fixing.",
      issues.map((i) => ({ path: `customFields.${i.key}`, message: i.message })),
    );
  }
  return values;
}
