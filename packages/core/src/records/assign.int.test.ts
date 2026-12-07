import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ForbiddenError, ValidationError } from "../errors.ts";
import { uploadImport } from "../import/imports.ts";
import { importMappingSuggestion, saveImportMapping } from "../import/mapping.ts";
import { checkImport, queueImport, runQueuedImport } from "../import/run.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { MemoryJobQueue } from "../providers/jobs.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { assignRecords } from "./assign.ts";
import { convertLead } from "./convert.ts";
import { createLead } from "./leads.ts";

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  const people: Member[] = [];
  for (const role of ["manager", "member", "member", "member"] as const) {
    const person = await createUser(db);
    await addMember(db, workspaceId, person.id, role);
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    people.push(member);
  }
  return { admin, people };
}

/** A sheet of `n` leads, each with its own email. */
const sheetOf = (n: number) =>
  new TextEncoder().encode(
    [
      "First name,Last name,Email",
      ...Array.from({ length: n }, (_, i) => `Lead,${String(i)},lead${String(i)}@example.test`),
    ].join("\n"),
  );

const ownersOf = async (db: Transaction, workspaceId: string) => {
  const rows = await db
    .select({ ownerId: schema.leads.ownerId })
    .from(schema.leads)
    .where(eq(schema.leads.workspaceId, workspaceId));
  const counts = new Map<string | null, number>();
  for (const { ownerId } of rows) counts.set(ownerId, (counts.get(ownerId) ?? 0) + 1);
  return counts;
};

describe("owners and assignment (task 5.1)", () => {
  test("100 imported leads split evenly across 4 people", async ({ db }) => {
    const { admin, people } = await setUp(db);
    const store = new MemoryFileStore();
    const sheet = await uploadImport(db, admin, { fileName: "leads.csv" }, sheetOf(100), store);
    const { mapping } = await importMappingSuggestion(db, admin, { id: sheet.id });
    await saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping });
    await checkImport(db, admin, { id: sheet.id }, store);
    const queue = new MemoryJobQueue();
    await queueImport(
      db,
      admin,
      { id: sheet.id, assign: { mode: "round_robin", userIds: people.map((p) => p.userId) } },
      queue,
    );
    await runQueuedImport(db, queue.sent[0]?.data);

    const counts = await ownersOf(db, admin.workspaceId);
    expect([...counts.values()]).toEqual([25, 25, 25, 25]);
    expect([...counts.keys()].sort()).toEqual(people.map((p) => p.userId).sort());
  });

  test("the creator owns a new record; a converted lead's records stay with its owner", async ({
    db,
  }) => {
    const { admin, people } = await setUp(db);
    const [manager] = people;
    if (!manager) throw new Error("no manager");
    const lead = await createLead(db, admin, { firstName: "Hina", email: "hina@example.test" });
    expect(lead.ownerId).toBe(admin.userId);

    await assignRecords(db, admin, { type: "lead", q: "hina", ownerId: manager.userId });
    const converted = await convertLead(db, admin, {
      id: lead.id,
      deal: { name: "Hina deal" },
    });
    const [contact] = await db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.id, converted.contactId));
    expect(contact?.ownerId).toBe(manager.userId);
  });

  test("a whole view is assigned at once, and audited; only admins and managers assign", async ({
    db,
  }) => {
    const { admin, people } = await setUp(db);
    const [manager, member] = people;
    if (!manager || !member) throw new Error("no people");
    // The member is on the manager's team; the manager's own leads go to them (task 5.2).
    await db
      .update(schema.memberships)
      .set({ managerId: manager.userId })
      .where(eq(schema.memberships.userId, member.userId));
    for (const name of ["Ali", "Alia", "Bilal"]) {
      await createLead(db, manager, {
        firstName: name,
        source: name === "Bilal" ? "Web" : "Referral",
      });
    }
    const result = await assignRecords(db, manager, {
      type: "lead",
      filters: {},
      q: "ali",
      ownerId: member.userId,
    });
    expect(result.assigned).toBe(2);
    expect((await ownersOf(db, admin.workspaceId)).get(member.userId)).toBe(2);
    expect(
      await db.$count(
        schema.auditLog,
        and(
          eq(schema.auditLog.workspaceId, admin.workspaceId),
          eq(schema.auditLog.action, "lead.assigned"),
        ),
      ),
    ).toBe(2);
    // Again: nothing to change.
    expect(
      (await assignRecords(db, manager, { type: "lead", q: "ali", ownerId: member.userId }))
        .assigned,
    ).toBe(0);

    await expect(
      assignRecords(db, member, { type: "lead", ownerId: member.userId }),
    ).rejects.toThrow(ForbiddenError);
    // A manager can't give records to someone outside their team.
    const outside = people[2];
    if (!outside) throw new Error("no third person");
    await expect(
      assignRecords(db, manager, { type: "lead", ownerId: outside.userId }),
    ).rejects.toThrow("only to themselves and their team");
    const stranger = await createUser(db);
    await expect(assignRecords(db, admin, { type: "lead", ownerId: stranger.id })).rejects.toThrow(
      ValidationError,
    );
  });
});
