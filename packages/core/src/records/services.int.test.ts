import {
  createWorkspaceDefaults,
  schema,
  type MembershipRole,
  type Transaction,
} from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, asc, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import {
  archiveAccount,
  createAccount,
  getAccount,
  listAccounts,
  updateAccount,
} from "./accounts.ts";
import { archiveCase, createCase, updateCase } from "./cases.ts";
import { archiveContact, createContact, updateContact } from "./contacts.ts";
import { archiveDeal, createDeal, updateDeal } from "./deals.ts";
import { archiveLead, createLead, updateLead } from "./leads.ts";

const { auditLog, casePriorities, caseStatuses, pipelineStages } = schema;

/** A workspace with its default pipeline and case settings, and a member acting in it. */
async function setUp(db: Transaction, role: MembershipRole = "manager") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, role);
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

async function auditFor(db: Transaction, actor: Member, entityId: string) {
  return db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.workspaceId, actor.workspaceId), eq(auditLog.entityId, entityId)))
    .orderBy(asc(auditLog.createdAt), asc(auditLog.id));
}

describe("every write creates an audit entry with old and new values", () => {
  test("contacts: create, update, archive", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, {
      firstName: "Sara",
      lastName: "Khan",
      email: "Sara@Example.com",
      phone: "0300 1234567",
    });
    await updateContact(db, actor, { id: contact.id, title: "Buyer", lifecycleStage: "prospect" });
    await archiveContact(db, actor, { id: contact.id });

    const audit = await auditFor(db, actor, contact.id);
    expect(audit.map((a) => a.action)).toEqual([
      "contact.created",
      "contact.updated",
      "contact.archived",
    ]);
    expect(audit.every((a) => a.actorId === actor.userId)).toBe(true);
    expect(audit[0]?.newValues).toMatchObject({
      firstName: "Sara",
      emailNormalized: "sara@example.com",
      phoneE164: "+923001234567",
    });
    // Only what changed, before and after.
    expect(audit[1]).toMatchObject({
      oldValues: { title: null, lifecycleStage: "lead" },
      newValues: { title: "Buyer", lifecycleStage: "prospect" },
    });
    expect(audit[2]?.oldValues).toEqual({ archivedAt: null });
  });

  test("accounts, leads, deals and cases are audited the same way", async ({ db }) => {
    const actor = await setUp(db);
    const account = await createAccount(db, actor, { name: "Acme Traders" });
    await updateAccount(db, actor, { id: account.id, city: "Lahore" });
    const lead = await createLead(db, actor, { companyName: "Beta Foods" });
    await updateLead(db, actor, { id: lead.id, status: "contacted" });
    const deal = await createDeal(db, actor, { name: "Annual order", accountId: account.id });
    await updateDeal(db, actor, { id: deal.id, amountMinor: 250_000_00 });
    const issue = await createCase(db, actor, { subject: "Late delivery", accountId: account.id });
    await updateCase(db, actor, { id: issue.id, description: "Two weeks late" });

    for (const [id, type, oldValues, newValues] of [
      [account.id, "account", { city: null }, { city: "Lahore" }],
      [lead.id, "lead", { status: "new" }, { status: "contacted" }],
      [deal.id, "deal", { amountMinor: null }, { amountMinor: 25_000_000 }],
      [issue.id, "case", { description: "" }, { description: "Two weeks late" }],
    ] as const) {
      const audit = await auditFor(db, actor, id);
      expect(audit.map((a) => a.action)).toEqual([`${type}.created`, `${type}.updated`]);
      expect(audit[1]).toMatchObject({ oldValues, newValues });
    }
    await archiveAccount(db, actor, { id: account.id });
    await archiveLead(db, actor, { id: lead.id });
    await archiveDeal(db, actor, { id: deal.id });
    await archiveCase(db, actor, { id: issue.id });
    for (const [id, type] of [
      [account.id, "account"],
      [lead.id, "lead"],
      [deal.id, "deal"],
      [issue.id, "case"],
    ] as const) {
      expect((await auditFor(db, actor, id)).at(-1)?.action).toBe(`${type}.archived`);
    }
  });

  test("an update that changes nothing writes nothing", async ({ db }) => {
    const actor = await setUp(db);
    const account = await createAccount(db, actor, { name: "Acme" });
    const same = await updateAccount(db, actor, { id: account.id, name: "Acme" });
    expect(same.version).toBe(account.version);
    expect(await auditFor(db, actor, account.id)).toHaveLength(1);
  });
});

describe("record services", () => {
  test("archived records are hidden from get and list", async ({ db }) => {
    const actor = await setUp(db);
    const kept = await createAccount(db, actor, { name: "Kept Ltd" });
    const gone = await createAccount(db, actor, { name: "Gone Ltd" });
    await archiveAccount(db, actor, { id: gone.id });

    expect((await listAccounts(db, actor)).map((a) => a.id)).toEqual([kept.id]);
    await expect(getAccount(db, actor, gone.id)).rejects.toThrow(NotFoundError);
    await expect(updateAccount(db, actor, { id: gone.id, name: "Back" })).rejects.toThrow(
      NotFoundError,
    );
  });

  test("an edit made against an older version is refused", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Ali" });
    const edited = await updateContact(db, actor, { id: contact.id, title: "CEO", version: 1 });
    expect(edited.version).toBe(2);
    await expect(
      updateContact(db, actor, { id: contact.id, title: "CTO", version: 1 }),
    ).rejects.toThrow(ConflictError);
  });

  test("phones use the workspace default country unless the record says otherwise", async ({
    db,
  }) => {
    const actor = await setUp(db);
    const local = await createContact(db, actor, { firstName: "A", phone: "0300-123-4567" });
    const uk = await createContact(db, actor, {
      firstName: "B",
      phone: "07911 123456",
      phoneCountry: "United Kingdom",
    });
    const bad = await createContact(db, actor, { firstName: "C", phone: "call after 5pm" });
    expect(local.phoneE164).toBe("+923001234567");
    expect(uk).toMatchObject({ phoneE164: "+447911123456", phoneCountry: "GB" });
    expect(bad).toMatchObject({ phoneE164: null, phoneRaw: "call after 5pm", phoneInvalid: true });

    const moved = await updateContact(db, actor, {
      id: uk.id,
      phoneCountry: null,
      phone: "0321 4567890",
    });
    expect(moved).toMatchObject({ phoneE164: "+923214567890", phoneCountry: null });
  });

  test("deals start in the first pipeline's first stage and close when won", async ({ db }) => {
    const actor = await setUp(db);
    const deal = await createDeal(db, actor, { name: "Pilot" });
    const stages = await db
      .select()
      .from(pipelineStages)
      .where(eq(pipelineStages.pipelineId, deal.pipelineId))
      .orderBy(asc(pipelineStages.position));
    expect(deal.stageId).toBe(stages[0]?.id);
    expect(deal.closedAt).toBeNull();

    const won = stages.find((s) => s.kind === "won");
    const closed = await updateDeal(db, actor, { id: deal.id, stageId: won?.id });
    expect(closed.closedAt).toBeInstanceOf(Date);
    const reopened = await updateDeal(db, actor, { id: deal.id, stageId: stages[1]?.id });
    expect(reopened.closedAt).toBeNull();
  });

  test("cases default to the first open status and Normal priority, and close", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Hina" });
    const issue = await createCase(db, actor, { subject: "Refund", contactId: contact.id });
    const [status] = await db
      .select()
      .from(caseStatuses)
      .where(eq(caseStatuses.id, issue.statusId));
    const [priority] = await db
      .select()
      .from(casePriorities)
      .where(eq(casePriorities.id, issue.priorityId));
    expect(status?.name).toBe("Open");
    expect(priority?.name).toBe("Normal");

    const [resolved] = await db
      .select()
      .from(caseStatuses)
      .where(and(eq(caseStatuses.workspaceId, actor.workspaceId), eq(caseStatuses.kind, "closed")));
    const closed = await updateCase(db, actor, { id: issue.id, statusId: resolved?.id });
    expect(closed.closedAt).toBeInstanceOf(Date);
  });

  test("links must point at active records in the same workspace", async ({ db }) => {
    const actor = await setUp(db);
    const other = await setUp(db);
    const theirs = await createAccount(db, other, { name: "Not yours" });
    await expect(
      createContact(db, actor, { firstName: "Zara", accountId: theirs.id }),
    ).rejects.toThrow(ValidationError);

    const archived = await createAccount(db, actor, { name: "Old Co" });
    await archiveAccount(db, actor, { id: archived.id });
    await expect(createDeal(db, actor, { name: "Deal", accountId: archived.id })).rejects.toThrow(
      ValidationError,
    );
  });

  test("a database rule comes back as a validation error, not a crash", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Only", lastName: "" });
    await expect(updateContact(db, actor, { id: contact.id, firstName: "" })).rejects.toThrow(
      "Enter a first or last name.",
    );
  });

  test("members create and update but can't archive; other workspaces are out of reach", async ({
    db,
  }) => {
    const manager = await setUp(db);
    const memberUser = await createUser(db);
    await addMember(db, manager.workspaceId, memberUser.id, "member");
    const member = await findMember(db, memberUser.id);
    if (!member) throw new Error("no member");

    const account = await createAccount(db, member, { name: "Member Made" });
    await updateAccount(db, member, { id: account.id, industry: "Retail" });
    await expect(archiveAccount(db, member, { id: account.id })).rejects.toThrow(ForbiddenError);

    const outsider = await setUp(db);
    await expect(getAccount(db, outsider, account.id)).rejects.toThrow(NotFoundError);
    await expect(updateAccount(db, outsider, { id: account.id, name: "Mine" })).rejects.toThrow(
      NotFoundError,
    );
  });
});
