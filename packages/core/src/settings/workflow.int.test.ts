import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ForbiddenError, ValidationError } from "../errors.ts";
import { listRecords } from "../lists/list.ts";
import { archiveCase, createCase, getCase } from "../records/cases.ts";
import { createDeal, getDeal, updateDeal } from "../records/deals.ts";
import { getRecordDetail } from "../records/detail.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import {
  addSetting,
  archivePipeline,
  archiveSetting,
  createPipeline,
  getWorkflowSettings,
  moveSetting,
  renamePipeline,
  updateSetting,
} from "./workflow.ts";

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const other = await createUser(db);
  await addMember(db, workspaceId, other.id, "member");
  const admin = await memberOf(db, user.id);
  const member = await memberOf(db, other.id);
  const settings = await getWorkflowSettings(db, admin);
  const pipeline = settings.pipelines[0];
  if (!pipeline) throw new Error("no pipeline");
  return { admin, member, settings, pipeline };
}

describe("pipelines, stages, case statuses and priorities (task 2.10)", () => {
  test("renaming a stage keeps existing records readable, under the new name", async ({ db }) => {
    const { admin, member, pipeline } = await setUp(db);
    const deal = await createDeal(db, member, { name: "Fleet" });
    const first = pipeline.stages[0];
    expect(first?.name).toBe("New");
    expect(deal.stageId).toBe(first?.id);

    await updateSetting(db, admin, { list: "stage", id: first?.id, name: "Inbound" });

    // The deal still opens, in the same stage, which now has the new name.
    expect((await getDeal(db, member, deal.id)).stageId).toBe(first?.id);
    expect(await getRecordDetail(db, member, { type: "deal", id: deal.id })).toMatchObject({
      stage: "Inbound",
      pipeline: "Sales",
    });
    const list = await listRecords(db, member, { type: "deal" });
    expect(list.rows).toEqual([expect.objectContaining({ id: deal.id, stage: "Inbound" })]);
    // And can still be edited.
    await updateDeal(db, member, { id: deal.id, name: "Fleet renewal" });
  });

  test("renaming a case status or priority keeps cases readable", async ({ db }) => {
    const { admin, member, settings } = await setUp(db);
    const contact = await db
      .insert(schema.contacts)
      .values({ workspaceId: admin.workspaceId, firstName: "Ali", ownerId: member.userId })
      .returning();
    const issue = await createCase(db, member, { subject: "Late", contactId: contact[0]?.id });
    const open = settings.caseStatuses.find((s) => s.id === issue.statusId);
    const normal = settings.casePriorities.find((p) => p.id === issue.priorityId);
    await updateSetting(db, admin, { list: "case_status", id: open?.id, name: "New" });
    await updateSetting(db, admin, { list: "case_priority", id: normal?.id, name: "Medium" });
    expect(await getRecordDetail(db, member, { type: "case", id: issue.id })).toMatchObject({
      status: "New",
      priority: "Medium",
    });
    expect((await getCase(db, member, issue.id)).statusId).toBe(open?.id);
  });

  test("add, reorder and change stages; kinds must fit the list", async ({ db }) => {
    const { admin, pipeline } = await setUp(db);
    const demo = await addSetting(db, admin, {
      list: "stage",
      pipelineId: pipeline.id,
      name: "Demo",
      probability: 40,
    });
    expect(demo).toMatchObject({ name: "Demo", kind: "open", probability: 40, position: 6 });
    await moveSetting(db, admin, { list: "stage", id: demo.id, direction: "up" });
    await moveSetting(db, admin, { list: "stage", id: demo.id, direction: "up" });
    const after = await getWorkflowSettings(db, admin);
    expect(after.pipelines[0]?.stages.map((s) => s.name)).toEqual([
      "New",
      "Qualified",
      "Proposal",
      "Negotiation",
      "Demo",
      "Won",
      "Lost",
    ]);
    await expect(
      updateSetting(db, admin, { list: "case_status", id: after.caseStatuses[0]?.id, kind: "won" }),
    ).rejects.toThrow(ValidationError);
    await expect(
      updateSetting(db, admin, { list: "stage", id: demo.id, probability: 140 }),
    ).rejects.toThrow();
  });

  test("something in use, or the last open one, can't be removed", async ({ db }) => {
    const { admin, member, pipeline } = await setUp(db);
    const deal = await createDeal(db, member, { name: "Busy" });
    await expect(archiveSetting(db, admin, { list: "stage", id: deal.stageId })).rejects.toThrow(
      '1 deal is still in "New". Move it first.',
    );

    // Removing every open stage but one is fine; the last one isn't.
    const open = pipeline.stages.filter((s) => s.kind === "open" && s.id !== deal.stageId);
    for (const stage of open) await archiveSetting(db, admin, { list: "stage", id: stage.id });
    const won = pipeline.stages.find((s) => s.kind === "won");
    await updateDeal(db, member, { id: deal.id, stageId: won?.id });
    await expect(archiveSetting(db, admin, { list: "stage", id: deal.stageId })).rejects.toThrow(
      "A pipeline needs at least one open stage.",
    );
    // Archived stages leave the choices for new deals.
    const settings = await getWorkflowSettings(db, admin);
    expect(settings.pipelines[0]?.stages.map((s) => s.name)).toEqual(["New", "Won", "Lost"]);
  });

  test("an archived status keeps old cases readable", async ({ db }) => {
    const { admin, member, settings } = await setUp(db);
    const waiting = settings.caseStatuses.find((s) => s.name === "Waiting on customer");
    const contact = await db
      .insert(schema.contacts)
      .values({ workspaceId: admin.workspaceId, firstName: "Hina", ownerId: member.userId })
      .returning();
    const issue = await createCase(db, member, {
      subject: "Refund",
      contactId: contact[0]?.id,
      statusId: waiting?.id,
    });
    await archiveCase(db, admin, { id: issue.id });
    await archiveSetting(db, admin, { list: "case_status", id: waiting?.id });
    const [row] = await db
      .select({ name: schema.caseStatuses.name })
      .from(schema.caseStatuses)
      .where(eq(schema.caseStatuses.id, issue.statusId));
    expect(row?.name).toBe("Waiting on customer");
  });

  test("pipelines: create with default stages, rename, keep at least one", async ({ db }) => {
    const { admin, pipeline } = await setUp(db);
    const renewals = await createPipeline(db, admin, { name: "Renewals" });
    await renamePipeline(db, admin, { id: renewals.id, name: "Renewals 2027" });
    const settings = await getWorkflowSettings(db, admin);
    expect(settings.pipelines.map((p) => [p.name, p.stages.map((s) => s.name)])).toEqual([
      ["Sales", ["New", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]],
      ["Renewals 2027", ["New", "Won", "Lost"]],
    ]);
    await archivePipeline(db, admin, { id: renewals.id });
    await expect(archivePipeline(db, admin, { id: pipeline.id })).rejects.toThrow(
      "Keep at least one pipeline.",
    );
  });

  test("only admins edit these lists, in the service and in row-level security", async ({ db }) => {
    const { admin, member, pipeline } = await setUp(db);
    await expect(
      updateSetting(db, member, { list: "stage", id: pipeline.stages[0]?.id, name: "Mine" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(createPipeline(db, member, { name: "X" })).rejects.toThrow(ForbiddenError);
    const renamed = await withUser(db, member.userId, (tx) =>
      tx
        .update(schema.pipelineStages)
        .set({ name: "Sneaky" })
        .where(eq(schema.pipelineStages.id, pipeline.stages[0]?.id ?? ""))
        .returning(),
    );
    expect(renamed).toEqual([]);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.userId, (inner) =>
        inner
          .insert(schema.casePriorities)
          .values({ workspaceId: admin.workspaceId, name: "Mine", position: 9 }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
    // Everyone reads them.
    expect((await getWorkflowSettings(db, member)).pipelines).toHaveLength(1);
  });
});
