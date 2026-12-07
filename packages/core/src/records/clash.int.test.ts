import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createFieldDefinition } from "../custom-fields/definitions.ts";
import { ConflictError } from "../errors.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { createAccount } from "./accounts.ts";
import { createContact, updateContact } from "./contacts.ts";
import { createDeal, updateDeal } from "./deals.ts";

// Task 5.3: two people edit the same record. Each save sends the changed fields and the values
// they had when that person opened the record.

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  const person = await createUser(db);
  await addMember(db, workspaceId, person.id, "admin");
  const colleague = await findMember(db, person.id);
  if (!admin || !colleague) throw new Error("no members");
  return { admin, colleague };
}

async function clashOf(save: Promise<unknown>) {
  try {
    await save;
  } catch (error) {
    if (error instanceof ConflictError) return error;
    throw error;
  }
  throw new Error("expected a clash");
}

describe("field-level saves (task 5.3)", () => {
  test("the same field twice: the second save is refused, saying who changed it", async ({
    db,
  }) => {
    const { admin, colleague } = await setUp(db);
    const contact = await createContact(db, admin, {
      firstName: "Hina",
      phone: "0300 1111111",
    });
    // Both open the record, then both change the phone.
    const opened = { phone: "0300 1111111" };
    await updateContact(db, admin, { id: contact.id, phone: "0300 2222222", expected: opened });
    const clash = await clashOf(
      updateContact(db, colleague, { id: contact.id, phone: "0300 3333333", expected: opened }),
    );
    expect(clash.message).toBe(
      `${admin.fullName} changed phone on this contact after you opened it.`,
    );
    expect(clash.details).toMatchObject({
      clashes: [
        { field: "phone", theirs: "0300 2222222", theirsLabel: null, changedBy: admin.fullName },
      ],
    });
    // The time is ISO 8601, for the browser to show in the person's own zone.
    const [first] = (clash.details?.clashes ?? []) as { changedAt: string }[];
    expect(new Date(first?.changedAt ?? "").toISOString()).toBe(first?.changedAt);
    const [stored] = await db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.id, contact.id));
    expect(stored).toMatchObject({ phoneRaw: "0300 2222222", version: 2 });

    // With the new value in front of them, saving again works.
    await updateContact(db, colleague, {
      id: contact.id,
      phone: "0300 3333333",
      expected: { phone: "0300 2222222" },
    });
  });

  test("different fields: both save", async ({ db }) => {
    const { admin, colleague } = await setUp(db);
    const contact = await createContact(db, admin, { firstName: "Hina", title: "Buyer" });
    await updateContact(db, admin, {
      id: contact.id,
      title: "Head buyer",
      expected: { title: "Buyer" },
    });
    await updateContact(db, colleague, {
      id: contact.id,
      email: "hina@example.test",
      expected: { email: "" },
    });
    const [stored] = await db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.id, contact.id));
    expect(stored).toMatchObject({ title: "Head buyer", email: "hina@example.test", version: 3 });
  });

  test("a clash on a link names the record it now points at (task 5.4)", async ({ db }) => {
    const { admin, colleague } = await setUp(db);
    const harrow = await createAccount(db, admin, { name: "Harrow Foods" });
    const indus = await createAccount(db, admin, { name: "Indus Mills" });
    const contact = await createContact(db, admin, { firstName: "Hina" });
    await updateContact(db, admin, { id: contact.id, accountId: harrow.id, expected: {} });
    const clash = await clashOf(
      updateContact(db, colleague, {
        id: contact.id,
        accountId: indus.id,
        expected: { accountId: null },
      }),
    );
    expect(clash.details).toMatchObject({
      clashes: [{ field: "accountId", theirs: harrow.id, theirsLabel: "Harrow Foods" }],
    });
  });

  test("custom fields and other record types clash per field too", async ({ db }) => {
    const { admin, colleague } = await setUp(db);
    await createFieldDefinition(db, admin, { recordType: "deal", label: "Seats", type: "number" });
    await createFieldDefinition(db, admin, { recordType: "deal", label: "Region", type: "text" });
    const deal = await createDeal(db, admin, {
      name: "Fleet",
      amountMinor: 100_000,
      customFields: { seats: 5, region: "North" },
    });
    const save = (who: Member, data: Record<string, unknown>) =>
      updateDeal(db, who, { id: deal.id, ...data });
    await save(admin, { customFields: { seats: 8 }, expected: { customFields: { seats: "5" } } });
    // Another custom field is fine; the same one clashes.
    await save(colleague, {
      customFields: { region: "South" },
      expected: { customFields: { region: "North" } },
    });
    const clash = await clashOf(
      save(colleague, { customFields: { seats: 6 }, expected: { customFields: { seats: "5" } } }),
    );
    expect(clash.details).toMatchObject({ clashes: [{ field: "customFields.seats", theirs: 8 }] });
    // Money, as the form sends it.
    await save(admin, { amountMinor: 200_000, expected: { amountMinor: 100_000 } });
    await expect(
      save(colleague, { amountMinor: 300_000, expected: { amountMinor: 100_000 } }),
    ).rejects.toThrow(ConflictError);
  });
});
