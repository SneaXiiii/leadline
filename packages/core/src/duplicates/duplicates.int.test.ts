import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors.ts";
import { createContact } from "../records/contacts.ts";
import { createDeal } from "../records/deals.ts";
import { createLead } from "../records/leads.ts";
import { createTask } from "../tasks/tasks.ts";
import { logActivity } from "../timeline/log-activity.ts";
import { listTimeline } from "../timeline/timeline.ts";
import { findMember } from "../workspaces/membership.ts";
import { findDuplicates, mergeRecords } from "./duplicates.ts";

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  return { admin };
}

describe("duplicates and merging (task 4.9)", () => {
  test("records sharing an email or a phone are grouped", async ({ db }) => {
    const { admin } = await setUp(db);
    const contact = (data: Record<string, string>) => createContact(db, admin, data);
    const sara = await contact({ firstName: "Sara", email: "sara@example.test" });
    const saraAgain = await contact({ firstName: "Sara K", email: " SARA@example.test " });
    // Omar's two records share a phone written two ways; the third shares the second's email.
    const omar = await contact({ firstName: "Omar", phone: "0300 1234567" });
    const omar2 = await contact({
      firstName: "Omar",
      phone: "+92 300 1234567",
      email: "omar@example.test",
    });
    const omar3 = await contact({ firstName: "O.", email: "omar@example.test" });
    await contact({ firstName: "Nadia", email: "nadia@example.test" });

    const groups = await findDuplicates(db, admin, { type: "contact" });
    const ids = groups.map((g) => g.records.map((r) => r.id).sort());
    expect(ids).toHaveLength(2);
    expect(ids).toContainEqual([sara.id, saraAgain.id].sort());
    expect(ids).toContainEqual([omar.id, omar2.id, omar3.id].sort());
    expect(groups.find((g) => g.records.length === 2)?.reason).toBe(
      "Same email: sara@example.test",
    );
    expect(await findDuplicates(db, admin, { type: "lead" })).toEqual([]);
  });

  test("merging keeps both timelines and moves tasks and deals", async ({ db }) => {
    const { admin } = await setUp(db);
    const keep = await createContact(db, admin, { firstName: "Sara", email: "sara@example.test" });
    const other = await createContact(db, admin, {
      firstName: "Sara",
      lastName: "Khan",
      email: "sara@example.test",
      title: "Buyer",
      customFields: {},
    });
    await logActivity(db, admin, {
      type: "note",
      record: { type: "contact", id: keep.id },
      body: "Kept note",
    });
    await logActivity(db, admin, {
      type: "note",
      record: { type: "contact", id: other.id },
      body: "Merged note",
    });
    await createTask(db, admin, {
      title: "Send price list",
      due: "2030-01-01T10:00",
      record: { type: "contact", id: other.id },
    });
    const deal = await createDeal(db, admin, { name: "Sara deal", contactId: other.id });

    const result = await mergeRecords(db, admin, {
      type: "contact",
      keepId: keep.id,
      mergeId: other.id,
      take: ["name", "title"],
    });
    expect(result.moved).toMatchObject({ tasks: 1, deals: 1 });

    const [kept] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, keep.id));
    expect(kept).toMatchObject({ firstName: "Sara", lastName: "Khan", title: "Buyer", version: 2 });
    const [gone] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, other.id));
    expect(gone?.archivedAt).not.toBeNull();
    expect(gone?.mergedIntoId).toBe(keep.id);

    const timeline = await listTimeline(db, admin, { record: { type: "contact", id: keep.id } });
    expect(timeline.entries.map((e) => e.body).sort()).toEqual(["Kept note", "Merged note"]);
    const [movedDeal] = await db.select().from(schema.deals).where(eq(schema.deals.id, deal.id));
    expect(movedDeal?.contactId).toBe(keep.id);
    const [task] = await db
      .select()
      .from(schema.tasks)
      .where(eq(schema.tasks.workspaceId, admin.workspaceId));
    expect(task?.contactId).toBe(keep.id);

    // The merged one can't be merged again; there are no duplicates left.
    await expect(
      mergeRecords(db, admin, { type: "contact", keepId: keep.id, mergeId: other.id }),
    ).rejects.toThrow(NotFoundError);
    expect(await findDuplicates(db, admin, { type: "contact" })).toEqual([]);
  });

  test("leads merge too; the same record twice and members are refused", async ({ db }) => {
    const { admin } = await setUp(db);
    const a = await createLead(db, admin, { firstName: "Ali", phone: "0321 7654321" });
    const b = await createLead(db, admin, {
      companyName: "Ali Traders",
      phone: "+923217654321",
      source: "Referral",
    });
    expect(await findDuplicates(db, admin, { type: "lead" })).toHaveLength(1);
    await expect(
      mergeRecords(db, admin, { type: "lead", keepId: a.id, mergeId: a.id }),
    ).rejects.toThrow(ValidationError);

    const person = await createUser(db);
    await addMember(db, admin.workspaceId, person.id, "member");
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    await expect(findDuplicates(db, member, { type: "lead" })).rejects.toThrow(ForbiddenError);
    await expect(
      mergeRecords(db, member, { type: "lead", keepId: a.id, mergeId: b.id }),
    ).rejects.toThrow(ForbiddenError);

    await mergeRecords(db, admin, {
      type: "lead",
      keepId: a.id,
      mergeId: b.id,
      take: ["company", "source"],
    });
    const [lead] = await db.select().from(schema.leads).where(eq(schema.leads.id, a.id));
    expect(lead).toMatchObject({
      firstName: "Ali",
      companyName: "Ali Traders",
      source: "Referral",
    });
  });
});
