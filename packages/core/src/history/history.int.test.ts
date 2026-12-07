import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createFieldDefinition } from "../custom-fields/definitions.ts";
import { ConflictError, NotFoundError } from "../errors.ts";
import { createContact, updateContact } from "../records/contacts.ts";
import { createDeal, updateDeal } from "../records/deals.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { recordHistory, undoChange } from "./history.ts";

// Task 5.7: a record's history, and undo for field changes.

async function setUp(db: Transaction, role: "admin" | "member" = "admin") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const join = async () => {
    const person = await createUser(db, { fullName: "Teammate" });
    await addMember(db, workspaceId, person.id, role);
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    return member;
  };
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  return { admin, ali: await join(), sara: await join() };
}

const storedContact = async (db: Transaction, id: string) => {
  const [row] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, id));
  return row;
};

describe("record history (task 5.7)", () => {
  test("undo puts the fields back, is logged, and can't run twice", async ({ db }) => {
    const { admin, ali } = await setUp(db);
    const contact = await createContact(db, admin, {
      firstName: "Hina",
      title: "Buyer",
      phone: "0300 1111111",
    });
    await updateContact(db, ali, { id: contact.id, title: "Head buyer", phone: "0300 2222222" });

    const before = await recordHistory(db, admin, { type: "contact", id: contact.id });
    expect(before.entries.map((e) => e.verb)).toEqual(["updated", "created"]);
    const [change] = before.entries;
    expect(change).toMatchObject({ actorName: "Teammate", undoable: true, undone: false });
    expect(change?.changes).toEqual(
      expect.arrayContaining([
        { field: "title", from: "Buyer", to: "Head buyer" },
        { field: "phone", from: "0300 1111111", to: "0300 2222222" },
      ]),
    );
    // Derived columns (E.164, the "invalid" flag) aren't listed.
    expect(change?.changes.map((c) => c.field).sort()).toEqual(["phone", "title"]);

    await undoChange(db, admin, { auditId: change?.id });
    expect(await storedContact(db, contact.id)).toMatchObject({
      title: "Buyer",
      phoneRaw: "0300 1111111",
      phoneE164: "+923001111111",
    });

    const after = await recordHistory(db, admin, { type: "contact", id: contact.id });
    expect(after.entries.map((e) => e.verb)).toEqual(["undone", "updated", "created"]);
    const [undo, original] = after.entries;
    expect(undo).toMatchObject({ undoable: false, undidChangeAt: change?.at });
    expect(undo?.changes).toEqual(
      expect.arrayContaining([{ field: "title", from: "Head buyer", to: "Buyer" }]),
    );
    expect(original).toMatchObject({ id: change?.id, undone: true, undoable: false });

    await expect(undoChange(db, admin, { auditId: change?.id })).rejects.toThrow(
      "That change has already been undone.",
    );
  });

  test("a field changed since is not overwritten: the undo is refused with who", async ({ db }) => {
    const { admin, ali } = await setUp(db);
    const contact = await createContact(db, admin, { firstName: "Hina", title: "Buyer" });
    await updateContact(db, admin, { id: contact.id, title: "Head buyer" });
    const [mine] = (await recordHistory(db, admin, { type: "contact", id: contact.id })).entries;
    await updateContact(db, ali, { id: contact.id, title: "Owner" });

    const refused = undoChange(db, admin, { auditId: mine?.id });
    await expect(refused).rejects.toThrow(ConflictError);
    await expect(refused).rejects.toThrow("Teammate changed title on this contact");
    expect(await storedContact(db, contact.id)).toMatchObject({ title: "Owner" });
  });

  test("links and stages show names; custom fields undo one by one", async ({ db }) => {
    const { admin } = await setUp(db);
    await createFieldDefinition(db, admin, { recordType: "deal", label: "Seats", type: "number" });
    const deal = await createDeal(db, admin, { name: "Fleet", customFields: { seats: 5 } });
    const [stages] = await Promise.all([
      db
        .select({ id: schema.pipelineStages.id, name: schema.pipelineStages.name })
        .from(schema.pipelineStages)
        .where(eq(schema.pipelineStages.workspaceId, admin.workspaceId))
        .orderBy(schema.pipelineStages.position),
    ]);
    const [, second] = stages;
    if (!second) throw new Error("no stages");
    await updateDeal(db, admin, { id: deal.id, stageId: second.id, customFields: { seats: 8 } });

    const { entries, names } = await recordHistory(db, admin, { type: "deal", id: deal.id });
    const [change] = entries;
    expect(change?.changes).toEqual(
      expect.arrayContaining([
        { field: "stageId", from: deal.stageId, to: second.id },
        { field: "customFields.seats", from: 5, to: 8 },
      ]),
    );
    expect(names[second.id]).toBe(second.name);

    await undoChange(db, admin, { auditId: change?.id });
    const [row] = await db.select().from(schema.deals).where(eq(schema.deals.id, deal.id));
    expect(row).toMatchObject({ stageId: deal.stageId, customFields: { seats: 5 } });
  });

  test("people read the history of records they see, not others' or the workspace's", async ({
    db,
  }) => {
    const { admin, ali, sara } = await setUp(db, "member");
    const contact = await createContact(db, ali, { firstName: "Alina" });
    await updateContact(db, ali, { id: contact.id, title: "Buyer" });

    const mine = await recordHistory(db, ali, { type: "contact", id: contact.id });
    expect(mine.entries.map((e) => e.verb)).toEqual(["updated", "created"]);
    await expect(recordHistory(db, sara, { type: "contact", id: contact.id })).rejects.toThrow(
      NotFoundError,
    );
    await expect(undoChange(db, sara, { auditId: mine.entries[0]?.id })).rejects.toThrow(
      NotFoundError,
    );

    // Entries about the workspace itself stay with admins and managers.
    await db.insert(schema.auditLog).values({
      workspaceId: admin.workspaceId,
      actorId: admin.userId,
      action: "membership.role_changed",
      entityType: "membership",
      entityId: sara.userId,
    });
    const seen = (who: Member) =>
      withUser(db, who.userId, (tx) =>
        tx
          .select({ id: schema.auditLog.id })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.workspaceId, who.workspaceId),
              eq(schema.auditLog.entityType, "membership"),
            ),
          ),
      );
    expect(await seen(admin)).toHaveLength(1);
    expect(await seen(ali)).toEqual([]);
  });
});
