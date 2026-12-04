import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ZodError } from "zod";
import { ConflictError } from "../errors.ts";
import { findMember } from "../workspaces/membership.ts";
import { createRecord, updateRecord } from "./write.ts";

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

describe("createRecord / updateRecord (quick-add and edit forms)", () => {
  test("creates each type through its own service and says what it made", async ({ db }) => {
    const actor = await setUp(db);
    const company = await createRecord(db, actor, { type: "account", data: { name: "Acme" } });
    expect(company).toMatchObject({ type: "account", name: "Acme", version: 1 });
    expect(company.accountId).toBe(company.id);

    const contact = await createRecord(db, actor, {
      type: "contact",
      data: { firstName: "Sara", lastName: "Khan", accountId: company.id },
    });
    expect(contact).toMatchObject({ name: "Sara Khan", accountId: company.id });

    const issue = await createRecord(db, actor, {
      type: "case",
      data: { subject: "Late order", contactId: contact.id, accountId: contact.accountId },
    });
    expect(issue.name).toBe("Late order");
    const deal = await createRecord(db, actor, { type: "deal", data: { name: "Pilot" } });
    expect(deal.name).toBe("Pilot");
    const lead = await createRecord(db, actor, { type: "lead", data: { companyName: "Gulf Co" } });
    expect(lead.name).toBe("Gulf Co");

    // The services audited every create.
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.workspaceId, actor.workspaceId)));
    expect(audited.map((a) => a.action).sort()).toEqual([
      "account.created",
      "case.created",
      "contact.created",
      "deal.created",
      "lead.created",
    ]);
  });

  test("updates only what was sent and checks the version", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createRecord(db, actor, {
      type: "contact",
      data: { firstName: "Omar", lastName: "Ali", title: "Buyer" },
    });
    const updated = await updateRecord(db, actor, {
      type: "contact",
      data: { id: contact.id, version: 1, lastName: "Aziz" },
    });
    expect(updated).toMatchObject({ name: "Omar Aziz", version: 2 });
    const [row] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contact.id));
    expect(row?.title).toBe("Buyer");

    await expect(
      updateRecord(db, actor, {
        type: "contact",
        data: { id: contact.id, version: 1, title: "X" },
      }),
    ).rejects.toThrow(ConflictError);
  });

  test("invalid data is refused by the type's schema", async ({ db }) => {
    const actor = await setUp(db);
    await expect(
      createRecord(db, actor, { type: "case", data: { subject: "No one" } }),
    ).rejects.toThrow("Choose the contact or company this case is about.");
    await expect(createRecord(db, actor, { type: "planet", data: {} })).rejects.toThrow(ZodError);
  });
});
