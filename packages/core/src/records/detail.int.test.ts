import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { NotFoundError } from "../errors.ts";
import { findMember } from "../workspaces/membership.ts";
import { archiveAccount, createAccount } from "./accounts.ts";
import { archiveCase, createCase } from "./cases.ts";
import { createContact } from "./contacts.ts";
import { archiveDeal, createDeal } from "./deals.ts";
import { RELATED_LIMIT, getRecordDetail } from "./detail.ts";
import { createLead } from "./leads.ts";

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "manager");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

describe("record detail with related records (task 2.6)", () => {
  test("a contact shows its company, deals and cases; archived ones are left out", async ({
    db,
  }) => {
    const actor = await setUp(db);
    const company = await createAccount(db, actor, { name: "Indus Traders" });
    const contact = await createContact(db, actor, {
      firstName: "Ayesha",
      lastName: "Malik",
      accountId: company.id,
    });
    const deal = await createDeal(db, actor, {
      name: "Annual order",
      contactId: contact.id,
      accountId: company.id,
      amountMinor: 250_000_00,
    });
    const gone = await createDeal(db, actor, { name: "Old deal", contactId: contact.id });
    await archiveDeal(db, actor, { id: gone.id });
    const issue = await createCase(db, actor, { subject: "Late delivery", contactId: contact.id });
    const closedCase = await createCase(db, actor, { subject: "Archived", contactId: contact.id });
    await archiveCase(db, actor, { id: closedCase.id });

    const detail = await getRecordDetail(db, actor, { type: "contact", id: contact.id });
    if (detail.type !== "contact") throw new Error("wrong type");
    expect(detail.record.id).toBe(contact.id);
    expect(detail.company).toEqual({ id: company.id, name: "Indus Traders" });
    expect(detail.deals).toEqual({
      total: 1,
      rows: [
        expect.objectContaining({
          id: deal.id,
          name: "Annual order",
          stage: "New",
          stageKind: "open",
        }),
      ],
    });
    expect(detail.cases.rows).toEqual([
      expect.objectContaining({ id: issue.id, subject: "Late delivery", status: "Open" }),
    ]);
    expect(detail.leads).toEqual([]);
  });

  test("a company lists its contacts, deals and cases, and counts beyond the limit", async ({
    db,
  }) => {
    const actor = await setUp(db);
    const company = await createAccount(db, actor, { name: "Big Co" });
    for (let i = 0; i < RELATED_LIMIT + 2; i++) {
      await createContact(db, actor, {
        firstName: "Person",
        lastName: String(i),
        accountId: company.id,
      });
    }
    await createDeal(db, actor, { name: "Fleet", accountId: company.id });
    await createCase(db, actor, { subject: "Billing", accountId: company.id });

    const detail = await getRecordDetail(db, actor, { type: "account", id: company.id });
    if (detail.type !== "account") throw new Error("wrong type");
    expect(detail.contacts.rows).toHaveLength(RELATED_LIMIT);
    expect(detail.contacts.total).toBe(RELATED_LIMIT + 2);
    expect(detail.deals.rows.map((d) => d.name)).toEqual(["Fleet"]);
    expect(detail.cases.rows.map((c) => c.subject)).toEqual(["Billing"]);
  });

  test("a deal and a case show their company and contact by name", async ({ db }) => {
    const actor = await setUp(db);
    const company = await createAccount(db, actor, { name: "Acme" });
    const contact = await createContact(db, actor, { firstName: "Bilal", lastName: "Shah" });
    const deal = await createDeal(db, actor, {
      name: "Pilot",
      accountId: company.id,
      contactId: contact.id,
    });
    const dealDetail = await getRecordDetail(db, actor, { type: "deal", id: deal.id });
    expect(dealDetail).toMatchObject({
      type: "deal",
      pipeline: "Sales",
      stage: "New",
      company: { id: company.id, name: "Acme" },
      contact: { id: contact.id, name: "Bilal Shah" },
    });

    const issue = await createCase(db, actor, { subject: "Broken", accountId: company.id });
    await archiveAccount(db, actor, { id: company.id });
    const caseDetail = await getRecordDetail(db, actor, { type: "case", id: issue.id });
    // The company was archived since: the case still opens, without the link.
    expect(caseDetail).toMatchObject({
      type: "case",
      status: "Open",
      priority: "Normal",
      company: null,
      contact: null,
    });
  });

  test("a converted lead links to the contact it became, and the contact back", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Hina", lastName: "Raza" });
    const lead = await createLead(db, actor, { firstName: "Hina", lastName: "Raza" });
    // Conversion itself is task 2.9; link the rows directly here.
    await db
      .update(schema.leads)
      .set({ status: "converted", convertedAt: new Date(), convertedContactId: contact.id })
      .where(eq(schema.leads.id, lead.id));

    const leadDetail = await getRecordDetail(db, actor, { type: "lead", id: lead.id });
    expect(leadDetail).toMatchObject({
      contact: { id: contact.id, name: "Hina Raza" },
      company: null,
      deal: null,
    });
    const contactDetail = await getRecordDetail(db, actor, { type: "contact", id: contact.id });
    if (contactDetail.type !== "contact") throw new Error("wrong type");
    expect(contactDetail.leads).toEqual([
      expect.objectContaining({ id: lead.id, name: "Hina Raza" }),
    ]);
  });

  test("records in another workspace, archived or missing are not found", async ({ db }) => {
    const actor = await setUp(db);
    const outsider = await setUp(db);
    const company = await createAccount(db, actor, { name: "Private" });
    await expect(
      getRecordDetail(db, outsider, { type: "account", id: company.id }),
    ).rejects.toThrow(NotFoundError);
    await archiveAccount(db, actor, { id: company.id });
    await expect(getRecordDetail(db, actor, { type: "account", id: company.id })).rejects.toThrow(
      NotFoundError,
    );
    await expect(
      getRecordDetail(db, actor, { type: "contact", id: "01938c4e-0000-7000-8000-000000000000" }),
    ).rejects.toThrow(NotFoundError);
  });
});
