import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, desc, eq, ilike } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { archiveInput, dealCreate, dealUpdate } from "../schemas/records.ts";
import { checkCustomFields } from "../custom-fields/definitions.ts";
import type { Member } from "../workspaces/membership.ts";
import {
  archiveRow,
  asActor,
  assertLinkable,
  assertUnchanged,
  assertVersion,
  auditCreated,
  owned,
  found,
  saveChanges,
} from "./shared.ts";

const { accounts, contacts, deals, pipelineStages, pipelines } = schema;
export type Deal = typeof deals.$inferSelect;

async function lockDeal(tx: Transaction, actor: Member, id: string): Promise<Deal> {
  const [row] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.id, id), eq(deals.workspaceId, actor.workspaceId), notArchived(deals)))
    .for("update");
  return found(row, "deal");
}

const noPipeline = () =>
  new ValidationError("Some fields need fixing.", [
    { path: "pipelineId", message: "Choose a pipeline. An admin can add one in Settings." },
  ]);

/** The pipeline to use: the one asked for, or the workspace's first. */
async function resolvePipeline(tx: Transaction, actor: Member, pipelineId?: string) {
  const [pipeline] = await tx
    .select({ id: pipelines.id })
    .from(pipelines)
    .where(
      and(
        eq(pipelines.workspaceId, actor.workspaceId),
        notArchived(pipelines),
        pipelineId ? eq(pipelines.id, pipelineId) : undefined,
      ),
    )
    .orderBy(asc(pipelines.position))
    .limit(1);
  if (!pipeline) throw noPipeline();
  return pipeline.id;
}

/** The stage to use (the one asked for, or the pipeline's first), and whether it closes the deal. */
async function resolveStage(tx: Transaction, pipelineId: string, stageId?: string) {
  const [stage] = await tx
    .select({ id: pipelineStages.id, kind: pipelineStages.kind })
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.pipelineId, pipelineId),
        notArchived(pipelineStages),
        stageId ? eq(pipelineStages.id, stageId) : undefined,
      ),
    )
    .orderBy(asc(pipelineStages.position))
    .limit(1);
  if (!stage) {
    throw new ValidationError("Some fields need fixing.", [
      { path: "stageId", message: "That stage isn't in the deal's pipeline." },
    ]);
  }
  return stage;
}

export async function createDeal(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.create");
  const data = dealCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
    await assertLinkable(tx, contacts, data.contactId, "contactId", "contact");
    const pipelineId = await resolvePipeline(tx, actor, data.pipelineId);
    const stage = await resolveStage(tx, pipelineId, data.stageId);
    const values = {
      customFields: await checkCustomFields(tx, actor, "deal", data.customFields, null),
      name: data.name,
      accountId: data.accountId ?? null,
      contactId: data.contactId ?? null,
      pipelineId,
      stageId: stage.id,
      amountMinor: data.amountMinor ?? null,
      currency: data.currency ?? "PKR",
      expectedCloseDate: data.expectedCloseDate ?? null,
      closedAt: stage.kind === "open" ? null : new Date(),
    };
    const [row] = await tx
      .insert(deals)
      .values({ ...owned(actor), ...values })
      .returning();
    const deal = found(row, "deal");
    await auditCreated(tx, actor, "deal", deal);
    return deal;
  });
}

export async function updateDeal(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.update");
  const { id, version, expected, ...data } = dealUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockDeal(tx, actor, id);
    assertVersion(before.version, version);
    await assertUnchanged(tx, "deal", before, expected);
    const patch: Partial<Deal> = {};
    for (const key of ["name", "amountMinor", "currency", "expectedCloseDate"] as const) {
      if (data[key] !== undefined) Object.assign(patch, { [key]: data[key] });
    }
    if (data.accountId !== undefined) {
      await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
      patch.accountId = data.accountId;
    }
    if (data.contactId !== undefined) {
      await assertLinkable(tx, contacts, data.contactId, "contactId", "contact");
      patch.contactId = data.contactId;
    }
    if (data.pipelineId !== undefined || data.stageId !== undefined) {
      const pipelineId = await resolvePipeline(tx, actor, data.pipelineId ?? before.pipelineId);
      // Moving to another pipeline without a stage starts at that pipeline's first stage.
      const stageId =
        data.stageId ?? (pipelineId === before.pipelineId ? before.stageId : undefined);
      const stage = await resolveStage(tx, pipelineId, stageId);
      patch.pipelineId = pipelineId;
      patch.stageId = stage.id;
      if (stage.id !== before.stageId) {
        patch.closedAt = stage.kind === "open" ? null : (before.closedAt ?? new Date());
      }
    }
    if (data.customFields !== undefined) {
      patch.customFields = await checkCustomFields(
        tx,
        actor,
        "deal",
        data.customFields,
        before.customFields,
      );
    }
    return saveChanges(tx, actor, "deal", before, patch, (set) =>
      tx.update(deals).set(set).where(eq(deals.id, id)).returning(),
    );
  });
}

export async function archiveDeal(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.archive");
  const { id, version } = archiveInput.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockDeal(tx, actor, id);
    assertVersion(before.version, version);
    await archiveRow(tx, actor, "deal", before, (set) =>
      tx.update(deals).set(set).where(eq(deals.id, id)),
    );
  });
}

export async function getDeal(db: Db, actor: Member, id: string) {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(deals)
      .where(and(eq(deals.id, id), eq(deals.workspaceId, actor.workspaceId), notArchived(deals)));
    return found(row, "deal");
  });
}

export async function listDeals(
  db: Db,
  actor: Member,
  options: { search?: string; limit?: number } = {},
) {
  assertCan(actor, "records.read");
  return asActor(db, actor, (tx) =>
    tx
      .select()
      .from(deals)
      .where(
        and(
          eq(deals.workspaceId, actor.workspaceId),
          notArchived(deals),
          options.search ? ilike(deals.name, `%${options.search}%`) : undefined,
        ),
      )
      .orderBy(desc(deals.createdAt))
      .limit(Math.min(options.limit ?? 50, 200)),
  );
}
