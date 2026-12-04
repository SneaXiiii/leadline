import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, max, ne } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, auditCreated, created, found, saveChanges } from "../records/shared.ts";
import {
  pipelineArchive,
  pipelineCreate,
  pipelineRename,
  settingAdd,
  settingArchive,
  settingMove,
  settingUpdate,
  STAGE_KINDS,
  STATUS_KINDS,
  type SettingList,
} from "../schemas/workflow.ts";
import type { Member } from "../workspaces/membership.ts";

const { casePriorities, caseStatuses, cases, deals, pipelineStages, pipelines } = schema;

export interface SettingItem {
  id: string;
  name: string;
  position: number;
  version: number;
  /** A stage's open/won/lost, or a status's open/closed; null for priorities. */
  kind: string | null;
  /** A stage's chance of winning; null otherwise. */
  probability: number | null;
}

export interface WorkflowSettings {
  pipelines: { id: string; name: string; version: number; stages: SettingItem[] }[];
  caseStatuses: SettingItem[];
  casePriorities: SettingItem[];
}

const ENTITY: Record<SettingList, string> = {
  stage: "pipeline_stage",
  case_status: "case_status",
  case_priority: "case_priority",
};
const NOUN: Record<SettingList, string> = {
  stage: "stage",
  case_status: "status",
  case_priority: "priority",
};
const TABLES = { stage: pipelineStages, case_status: caseStatuses, case_priority: casePriorities };
/** The columns stages, statuses and priorities share (plus whatever else a row has). */
interface SettingRow {
  [column: string]: unknown;
  id: string;
  workspaceId: string;
  name: string;
  position: number;
  version: number;
  kind?: string;
  probability?: number;
  pipelineId?: string;
}

const item = (row: SettingRow): SettingItem => ({
  id: row.id,
  name: row.name,
  position: row.position,
  version: row.version,
  kind: row.kind ?? null,
  probability: row.probability ?? null,
});

/** Every active pipeline with its stages, and the case statuses and priorities, in order. */
export async function getWorkflowSettings(db: Db, actor: Member): Promise<WorkflowSettings> {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const ws = actor.workspaceId;
    const pipelineRows = await tx
      .select()
      .from(pipelines)
      .where(and(eq(pipelines.workspaceId, ws), notArchived(pipelines)))
      .orderBy(asc(pipelines.position), asc(pipelines.createdAt));
    const stageRows = await tx
      .select()
      .from(pipelineStages)
      .where(and(eq(pipelineStages.workspaceId, ws), notArchived(pipelineStages)))
      .orderBy(asc(pipelineStages.position), asc(pipelineStages.createdAt));
    const statusRows = await tx
      .select()
      .from(caseStatuses)
      .where(and(eq(caseStatuses.workspaceId, ws), notArchived(caseStatuses)))
      .orderBy(asc(caseStatuses.position), asc(caseStatuses.createdAt));
    const priorityRows = await tx
      .select()
      .from(casePriorities)
      .where(and(eq(casePriorities.workspaceId, ws), notArchived(casePriorities)))
      .orderBy(asc(casePriorities.position), asc(casePriorities.createdAt));
    return {
      pipelines: pipelineRows.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        stages: stageRows.filter((s) => s.pipelineId === p.id).map(item),
      })),
      caseStatuses: statusRows.map(item),
      casePriorities: priorityRows.map(item),
    };
  });
}

/** The active rows that share a list with `row` (a pipeline's stages, or all statuses). */
async function siblings(
  tx: Transaction,
  actor: Member,
  list: SettingList,
  pipelineId: string | undefined,
): Promise<SettingRow[]> {
  if (list === "stage") {
    return tx
      .select()
      .from(pipelineStages)
      .where(
        and(
          eq(pipelineStages.workspaceId, actor.workspaceId),
          eq(pipelineStages.pipelineId, pipelineId ?? ""),
          notArchived(pipelineStages),
        ),
      )
      .orderBy(asc(pipelineStages.position), asc(pipelineStages.createdAt));
  }
  const table = TABLES[list];
  return tx
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, actor.workspaceId), notArchived(table)))
    .orderBy(asc(table.position), asc(table.createdAt));
}

async function lockSetting(
  tx: Transaction,
  actor: Member,
  list: SettingList,
  id: string,
): Promise<SettingRow> {
  const table = TABLES[list];
  const [row] = await tx
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.workspaceId, actor.workspaceId), notArchived(table)))
    .for("update");
  return found(row as SettingRow | undefined, NOUN[list]);
}

/** Stops a change that would leave a list without anything new records can start in. */
function assertKeepsAnOpenOne(list: SettingList, remaining: SettingRow[]): void {
  if (list === "case_priority") {
    if (remaining.length === 0) throw new ValidationError("Keep at least one priority.");
    return;
  }
  if (!remaining.some((r) => r.kind === "open")) {
    throw new ValidationError(
      list === "stage"
        ? "A pipeline needs at least one open stage."
        : "Keep at least one open status.",
    );
  }
}

/** Adds a stage, status or priority at the end of its list. */
export async function addSetting(db: Db, actor: Member, input: unknown): Promise<SettingItem> {
  assertCan(actor, "settings.manage");
  const data = settingAdd.parse(input);
  return asActor(db, actor, async (tx) => {
    const ws = actor.workspaceId;
    if (data.list === "stage") {
      const [pipeline] = await tx
        .select({ id: pipelines.id })
        .from(pipelines)
        .where(
          and(
            eq(pipelines.id, data.pipelineId),
            eq(pipelines.workspaceId, ws),
            notArchived(pipelines),
          ),
        );
      found(pipeline, "pipeline");
    }
    const table = TABLES[data.list];
    const scope =
      data.list === "stage"
        ? and(eq(pipelineStages.workspaceId, ws), eq(pipelineStages.pipelineId, data.pipelineId))
        : eq(table.workspaceId, ws);
    const [last] = await tx
      .select({ position: max(table.position) })
      .from(table)
      .where(scope);
    const position = (last?.position ?? -1) + 1;
    const base = { ...created(actor), name: data.name, position };
    const rows =
      data.list === "stage"
        ? await tx
            .insert(pipelineStages)
            .values({
              ...base,
              pipelineId: data.pipelineId,
              kind: data.kind,
              probability: data.probability,
            })
            .returning()
        : data.list === "case_status"
          ? await tx
              .insert(caseStatuses)
              .values({ ...base, kind: data.kind })
              .returning()
          : await tx.insert(casePriorities).values(base).returning();
    const row = found(rows[0] as SettingRow | undefined, NOUN[data.list]);
    await auditCreated(tx, actor, ENTITY[data.list], row);
    return item(row);
  });
}

/**
 * Renames a stage, status or priority, or changes its kind or probability. Records point at it by
 * id, so they show the new name at once and nothing else changes.
 */
export async function updateSetting(db: Db, actor: Member, input: unknown): Promise<SettingItem> {
  assertCan(actor, "settings.manage");
  const { list, id, ...data } = settingUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockSetting(tx, actor, list, id);
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.kind !== undefined) {
      const allowed: readonly string[] =
        list === "stage" ? STAGE_KINDS : list === "case_status" ? STATUS_KINDS : [];
      if (!allowed.includes(data.kind)) {
        throw new ValidationError("Some fields need fixing.", [
          { path: "kind", message: `A ${NOUN[list]} can't be ${data.kind}.` },
        ]);
      }
      patch.kind = data.kind;
      const others = (await siblings(tx, actor, list, before.pipelineId)).filter(
        (r) => r.id !== id,
      );
      assertKeepsAnOpenOne(list, [...others, { ...before, kind: data.kind }]);
    }
    if (data.probability !== undefined && list === "stage") patch.probability = data.probability;
    const table = TABLES[list];
    const row = await saveChanges(
      tx,
      actor,
      ENTITY[list],
      before,
      patch,
      (set) =>
        tx.update(table).set(set).where(eq(table.id, id)).returning() as Promise<SettingRow[]>,
    );
    return item(row);
  });
}

/** Moves a stage, status or priority one place up or down its list. */
export async function moveSetting(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "settings.manage");
  const { list, id, direction } = settingMove.parse(input);
  await asActor(db, actor, async (tx) => {
    const target = await lockSetting(tx, actor, list, id);
    const order = await siblings(tx, actor, list, target.pipelineId);
    const from = order.findIndex((r) => r.id === id);
    const to = direction === "up" ? from - 1 : from + 1;
    const other = order[to];
    if (from < 0 || !other) return;
    order[to] = target;
    order[from] = other;
    // Rewrite positions 0..n-1, which also tidies gaps and ties left by earlier changes.
    const table = TABLES[list];
    for (const [position, row] of order.entries()) {
      if (row.position !== position) {
        await tx
          .update(table)
          .set({ position, updatedBy: actor.userId })
          .where(eq(table.id, row.id));
      }
    }
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: `${ENTITY[list]}.moved`,
      entityType: ENTITY[list],
      entityId: id,
      oldValues: { position: from },
      newValues: { position: to },
    });
  });
}

/**
 * Removes a stage, status or priority from use. Refused while active records still use it (move
 * them first), or if it's the last one new records could start in.
 */
export async function archiveSetting(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "settings.manage");
  const { list, id } = settingArchive.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockSetting(tx, actor, list, id);
    const inUse =
      list === "stage"
        ? await tx.$count(deals, and(eq(deals.stageId, id), notArchived(deals)))
        : await tx.$count(
            cases,
            and(
              eq(list === "case_status" ? cases.statusId : cases.priorityId, id),
              notArchived(cases),
            ),
          );
    if (inUse > 0) {
      const what = list === "stage" ? "deal" : "case";
      throw new ValidationError(
        `${String(inUse)} ${what}${inUse === 1 ? " is" : "s are"} still in "${before.name}". Move ${inUse === 1 ? "it" : "them"} first.`,
      );
    }
    const others = (await siblings(tx, actor, list, before.pipelineId)).filter((r) => r.id !== id);
    assertKeepsAnOpenOne(list, others);
    const table = TABLES[list];
    const archivedAt = new Date();
    await tx
      .update(table)
      .set({ archivedAt, updatedBy: actor.userId, version: before.version + 1 })
      .where(eq(table.id, id));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: `${ENTITY[list]}.archived`,
      entityType: ENTITY[list],
      entityId: id,
      oldValues: { archivedAt: null },
      newValues: { archivedAt: archivedAt.toISOString() },
    });
  });
}

/** A new pipeline, starting with New, Won and Lost stages. */
export async function createPipeline(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<{ id: string; name: string }> {
  assertCan(actor, "settings.manage");
  const { name } = pipelineCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    const [last] = await tx
      .select({ position: max(pipelines.position) })
      .from(pipelines)
      .where(eq(pipelines.workspaceId, actor.workspaceId));
    const [row] = await tx
      .insert(pipelines)
      .values({ ...created(actor), name, position: (last?.position ?? -1) + 1 })
      .returning();
    const pipeline = found(row, "pipeline");
    await tx.insert(pipelineStages).values(
      [
        { name: "New", kind: "open" as const, probability: 10 },
        { name: "Won", kind: "won" as const, probability: 100 },
        { name: "Lost", kind: "lost" as const, probability: 0 },
      ].map((stage, position) => ({
        ...created(actor),
        ...stage,
        position,
        pipelineId: pipeline.id,
      })),
    );
    await auditCreated(tx, actor, "pipeline", pipeline);
    return { id: pipeline.id, name: pipeline.name };
  });
}

export async function renamePipeline(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "settings.manage");
  const { id, name } = pipelineRename.parse(input);
  await asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(pipelines)
      .where(
        and(
          eq(pipelines.id, id),
          eq(pipelines.workspaceId, actor.workspaceId),
          notArchived(pipelines),
        ),
      )
      .for("update");
    const before = found(row, "pipeline");
    await saveChanges(tx, actor, "pipeline", before, { name }, (set) =>
      tx.update(pipelines).set(set).where(eq(pipelines.id, id)).returning(),
    );
  });
}

/** Retires a pipeline with no active deals; the workspace keeps at least one. */
export async function archivePipeline(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "settings.manage");
  const { id } = pipelineArchive.parse(input);
  await asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(pipelines)
      .where(
        and(
          eq(pipelines.id, id),
          eq(pipelines.workspaceId, actor.workspaceId),
          notArchived(pipelines),
        ),
      )
      .for("update");
    const before = found(row, "pipeline");
    const others = await tx.$count(
      pipelines,
      and(
        eq(pipelines.workspaceId, actor.workspaceId),
        notArchived(pipelines),
        ne(pipelines.id, id),
      ),
    );
    if (others === 0) throw new ValidationError("Keep at least one pipeline.");
    const inUse = await tx.$count(deals, and(eq(deals.pipelineId, id), notArchived(deals)));
    if (inUse > 0) {
      throw new ValidationError(
        `${String(inUse)} deal${inUse === 1 ? " is" : "s are"} still in "${before.name}". Move ${inUse === 1 ? "it" : "them"} first.`,
      );
    }
    const archivedAt = new Date();
    await tx
      .update(pipelines)
      .set({ archivedAt, updatedBy: actor.userId, version: before.version + 1 })
      .where(eq(pipelines.id, id));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "pipeline.archived",
      entityType: "pipeline",
      entityId: id,
      oldValues: { archivedAt: null },
      newValues: { archivedAt: archivedAt.toISOString() },
    });
  });
}
