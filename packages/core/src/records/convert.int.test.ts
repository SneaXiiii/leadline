import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, asc, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError, ValidationError } from "../errors.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { createAccount } from "./accounts.ts";
import { createContact } from "./contacts.ts";
import { convertLead, previewLeadConversion } from "./convert.ts";
import { createLead, updateLead } from "./leads.ts";

const { accounts, auditLog, contacts, deals, leads } = schema;

async function setUp(db: Transaction, role: "member" | "manager" = "member"): Promise<Member> {
  const { workspaceId, user } = await createWorkspaceWithUser(db, role);
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

const countOf = async (db: Transaction, table: typeof contacts | typeof accounts, ws: string) =>
  db.$count(table, eq(table.workspaceId, ws));

describe("lead conversion (task 2.9)", () => {
  test("a lead whose email exists links to that contact, with no duplicate", async ({ db }) => {
    const actor = await setUp(db);
    const existing = await createContact(db, actor, {
      firstName: "Sara",
      lastName: "Khan",
      email: "sara@example.com",
    });
    const lead = await createLead(db, actor, {
      firstName: "Sara",
      lastName: "K.",
      email: "  SARA@Example.com ",
    });

    expect(await previewLeadConversion(db, actor, { id: lead.id })).toMatchObject({
      contact: { id: existing.id, name: "Sara Khan", matchedOn: "email" },
      company: null,
    });
    const result = await convertLead(db, actor, { id: lead.id });
    expect(result).toMatchObject({ contactId: existing.id, linkedExistingContact: true });
    expect(await countOf(db, contacts, actor.workspaceId)).toBe(1);

    const [converted] = await db.select().from(leads).where(eq(leads.id, lead.id));
    expect(converted).toMatchObject({ status: "converted", convertedContactId: existing.id });
    expect(converted?.convertedAt).toBeInstanceOf(Date);
    // The contact moved on from "lead".
    const [contact] = await db.select().from(contacts).where(eq(contacts.id, existing.id));
    expect(contact?.lifecycleStage).toBe("prospect");
  });

  test("a phone match links too; no match creates the contact from the lead", async ({ db }) => {
    const actor = await setUp(db);
    const byPhone = await createContact(db, actor, { firstName: "Ali", phone: "0300 1234567" });
    const lead = await createLead(db, actor, { firstName: "Ali", phone: "+92 300 1234567" });
    expect((await convertLead(db, actor, { id: lead.id })).contactId).toBe(byPhone.id);

    const fresh = await createLead(db, actor, {
      firstName: "Hina",
      lastName: "Raza",
      email: "hina@example.com",
      title: "Buyer",
    });
    const result = await convertLead(db, actor, { id: fresh.id });
    expect(result.linkedExistingContact).toBe(false);
    const [contact] = await db.select().from(contacts).where(eq(contacts.id, result.contactId));
    expect(contact).toMatchObject({
      firstName: "Hina",
      lastName: "Raza",
      emailNormalized: "hina@example.com",
      title: "Buyer",
      lifecycleStage: "prospect",
    });
  });

  test("the company is matched by name or created, and a deal is optional", async ({ db }) => {
    const actor = await setUp(db);
    const indus = await createAccount(db, actor, { name: "Indus Traders" });
    const lead = await createLead(db, actor, { firstName: "Omar", companyName: " indus traders " });
    const result = await convertLead(db, actor, {
      id: lead.id,
      deal: { name: "First order", amountMinor: 50_000_00 },
    });
    expect(result.accountId).toBe(indus.id);
    const [deal] = await db
      .select()
      .from(deals)
      .where(eq(deals.id, result.dealId ?? ""));
    expect(deal).toMatchObject({
      name: "First order",
      amountMinor: 50_000_00,
      accountId: indus.id,
      contactId: result.contactId,
    });
    const [contact] = await db.select().from(contacts).where(eq(contacts.id, result.contactId));
    expect(contact?.accountId).toBe(indus.id);

    const other = await createLead(db, actor, { firstName: "Zara", companyName: "Gulf Co" });
    const second = await convertLead(db, actor, { id: other.id });
    expect(second.dealId).toBeNull();
    const [created] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.id, second.accountId ?? ""));
    expect(created?.name).toBe("Gulf Co");
  });

  test("a chosen contact, or a new one on request, overrides matching", async ({ db }) => {
    const actor = await setUp(db);
    const sara = await createContact(db, actor, { firstName: "Sara", email: "s@example.com" });
    const other = await createContact(db, actor, { firstName: "Someone" });
    const lead = await createLead(db, actor, { firstName: "Sara", email: "s@example.com" });
    expect((await convertLead(db, actor, { id: lead.id, contactId: other.id })).contactId).toBe(
      other.id,
    );
    const again = await createLead(db, actor, { firstName: "Sara", email: "s@example.com" });
    const forced = await convertLead(db, actor, { id: again.id, newContact: true });
    expect(forced.contactId).not.toBe(sara.id);
    expect(forced.linkedExistingContact).toBe(false);
  });

  test("converting is audited, happens once, and freezes the lead", async ({ db }) => {
    const actor = await setUp(db);
    const lead = await createLead(db, actor, { firstName: "Bilal" });
    await convertLead(db, actor, { id: lead.id });
    await expect(convertLead(db, actor, { id: lead.id })).rejects.toThrow(ConflictError);
    await expect(updateLead(db, actor, { id: lead.id, firstName: "B" })).rejects.toThrow(
      ValidationError,
    );
    const audit = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.workspaceId, actor.workspaceId), eq(auditLog.entityId, lead.id)))
      // UUIDv7 ids are time-ordered; without an ORDER BY the row order isn't defined.
      .orderBy(asc(auditLog.id));
    expect(audit.map((a) => a.action)).toEqual(["lead.created", "lead.converted"]);
  });

  test("a lead with only a company name can't become a contact", async ({ db }) => {
    const actor = await setUp(db);
    const lead = await createLead(db, actor, { companyName: "Nameless Ltd" });
    await expect(convertLead(db, actor, { id: lead.id })).rejects.toThrow(
      "Add the person's name to the lead before converting it.",
    );
    // Nothing was half-done: no company was created.
    expect(await countOf(db, accounts, actor.workspaceId)).toBe(0);
  });
});
