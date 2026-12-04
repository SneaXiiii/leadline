import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ForbiddenError, ValidationError } from "../errors.ts";
import { createContact, updateContact } from "../records/contacts.ts";
import { createDeal } from "../records/deals.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import {
  archiveFieldDefinition,
  createFieldDefinition,
  listFieldDefinitions,
  updateFieldDefinition,
} from "./definitions.ts";

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

/** An admin and a member in one workspace with its default settings. */
async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const other = await createUser(db);
  await addMember(db, workspaceId, other.id, "member");
  return { admin: await memberOf(db, user.id), member: await memberOf(db, other.id) };
}

describe("custom fields (task 2.8)", () => {
  test("an invalid picklist value is refused; a valid one is stored", async ({ db }) => {
    const { admin, member } = await setUp(db);
    const field = await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "Budget band",
      type: "picklist",
      options: ["Under 1M", "1M-5M", "Over 5M"],
    });
    expect(field).toMatchObject({ key: "budget_band", type: "picklist", position: 0 });

    await expect(
      createContact(db, member, {
        firstName: "Sara",
        customFields: { budget_band: "Huge" },
      }),
    ).rejects.toThrow("Choose one of: Under 1M, 1M-5M, Over 5M.");

    const contact = await createContact(db, member, {
      firstName: "Sara",
      customFields: { budget_band: "over 5m" },
    });
    // Stored as the choice is spelled.
    expect(contact.customFields).toEqual({ budget_band: "Over 5M" });

    await expect(
      updateContact(db, member, { id: contact.id, customFields: { budget_band: "Tiny" } }),
    ).rejects.toThrow(ValidationError);
  });

  test("each type is checked, blanks clear, unknown keys are refused", async ({ db }) => {
    const { admin, member } = await setUp(db);
    for (const [label, type] of [
      ["Seats", "number"],
      ["Renewal", "date"],
      ["Partner", "boolean"],
      ["Notes", "text"],
    ] as const) {
      await createFieldDefinition(db, admin, { recordType: "deal", label, type });
    }
    const deal = await createDeal(db, member, {
      name: "Fleet",
      customFields: { seats: "1,200", renewal: "2027-06-30", partner: "true", notes: " Big " },
    });
    expect(deal.customFields).toEqual({
      seats: 1200,
      renewal: "2027-06-30",
      partner: true,
      notes: "Big",
    });

    for (const bad of [{ seats: "many" }, { renewal: "2027-02-30" }, { partner: "maybe" }]) {
      await expect(createDeal(db, member, { name: "Bad", customFields: bad })).rejects.toThrow(
        ValidationError,
      );
    }
    await expect(
      createDeal(db, member, { name: "Bad", customFields: { colour: "red" } }),
    ).rejects.toThrow("There's no such field.");
  });

  test("required fields must have a value, on create and when cleared", async ({ db }) => {
    const { admin, member } = await setUp(db);
    await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "Source",
      type: "text",
      required: true,
    });
    await expect(createContact(db, member, { firstName: "Ali" })).rejects.toThrow("Enter Source.");
    const contact = await createContact(db, member, {
      firstName: "Ali",
      customFields: { source: "Referral" },
    });
    await expect(
      updateContact(db, member, { id: contact.id, customFields: { source: "" } }),
    ).rejects.toThrow("Enter Source.");
    // Other edits don't need the custom values sent again.
    const renamed = await updateContact(db, member, { id: contact.id, lastName: "Raza" });
    expect(renamed.customFields).toEqual({ source: "Referral" });
  });

  test("renaming keeps the key; archiving retires the field but keeps values", async ({ db }) => {
    const { admin, member } = await setUp(db);
    const field = await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "Tier",
      type: "picklist",
      options: ["Gold"],
    });
    const contact = await createContact(db, member, {
      firstName: "Hina",
      customFields: { tier: "Gold" },
    });
    const renamed = await updateFieldDefinition(db, admin, {
      id: field.id,
      label: "Customer tier",
      options: ["Gold", "Silver"],
    });
    expect(renamed).toMatchObject({ key: "tier", label: "Customer tier", version: 2 });

    await archiveFieldDefinition(db, admin, { id: field.id });
    expect(await listFieldDefinitions(db, member, { type: "contact" })).toEqual([]);
    const [row] = await db
      .select({ customFields: schema.contacts.customFields })
      .from(schema.contacts)
      .where(eq(schema.contacts.id, contact.id));
    expect(row?.customFields).toEqual({ tier: "Gold" });

    // A new field with the same name gets a new key, so old values never leak into it.
    const again = await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "Tier",
      type: "text",
    });
    expect(again.key).toBe("tier_2");
  });

  test("bad definitions are refused", async ({ db }) => {
    const { admin } = await setUp(db);
    await expect(
      createFieldDefinition(db, admin, { recordType: "lead", label: "Size", type: "picklist" }),
    ).rejects.toThrow("Add at least one choice.");
    await expect(
      createFieldDefinition(db, admin, {
        recordType: "lead",
        label: "Size",
        type: "picklist",
        options: ["S", "s"],
      }),
    ).rejects.toThrow("Each choice must be different.");
  });

  test("only admins define fields, in the service and in row-level security", async ({ db }) => {
    const { admin, member } = await setUp(db);
    await expect(
      createFieldDefinition(db, member, { recordType: "contact", label: "X", type: "text" }),
    ).rejects.toThrow(ForbiddenError);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.userId, (inner) =>
        inner.insert(schema.fieldDefinitions).values({
          workspaceId: admin.workspaceId,
          recordType: "contact",
          key: "sneaky",
          label: "Sneaky",
          type: "text",
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
    // Members still see the fields, so forms can show them.
    await createFieldDefinition(db, admin, { recordType: "contact", label: "X", type: "text" });
    expect(await listFieldDefinitions(db, member, { type: "contact" })).toHaveLength(1);
  });
});
