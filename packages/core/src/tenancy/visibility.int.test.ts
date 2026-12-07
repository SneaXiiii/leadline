import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { NotFoundError, ValidationError } from "../errors.ts";
import { uploadImport } from "../import/imports.ts";
import { importMappingSuggestion, saveImportMapping } from "../import/mapping.ts";
import { listImportRows } from "../import/review.ts";
import { checkImport } from "../import/run.ts";
import { listRecords } from "../lists/list.ts";
import { listTeam, setManager } from "../members/team.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { createAccount } from "../records/accounts.ts";
import { createLead, getLead, updateLead } from "../records/leads.ts";
import { searchEverything } from "../search/search.ts";
import { createTask, listTasks } from "../tasks/tasks.ts";
import { logActivity } from "../timeline/log-activity.ts";
import { listTimeline } from "../timeline/timeline.ts";
import { findMember, type Member } from "../workspaces/membership.ts";

// Task 5.2: members see their own records, managers their team's, admins all. Checked through
// the services, so the RLS policies and the service checks are both exercised.

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const join = async (role: "manager" | "member") => {
    const person = await createUser(db);
    await addMember(db, workspaceId, person.id, role);
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    return member;
  };
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  const manager = await join("manager");
  const ali = await join("member");
  const sara = await join("member");
  const membershipOf = async (who: Member) =>
    (await listTeam(db, admin)).find((p) => p.userId === who.userId)?.membershipId ?? "";
  await setManager(db, admin, { membershipId: await membershipOf(ali), managerId: manager.userId });

  const lead = (who: Member, firstName: string) =>
    createLead(db, who, { firstName, email: `${firstName.toLowerCase()}@example.test` });
  const leads = {
    ali: await lead(ali, "Alina"),
    sara: await lead(sara, "Sadia"),
    manager: await lead(manager, "Mona"),
  };
  return { admin, manager, ali, sara, leads, membershipOf };
}

const leadNames = async (db: Transaction, who: Member) =>
  (await listRecords(db, who, { type: "lead" })).rows.map((r) => r.firstName).sort();

describe("who sees what (task 5.2)", () => {
  test("lists: admins all, managers theirs and their team's, members their own", async ({ db }) => {
    const { admin, manager, ali, sara } = await setUp(db);
    expect(await leadNames(db, admin)).toEqual(["Alina", "Mona", "Sadia"]);
    expect(await leadNames(db, manager)).toEqual(["Alina", "Mona"]);
    expect(await leadNames(db, ali)).toEqual(["Alina"]);
    expect(await leadNames(db, sara)).toEqual(["Sadia"]);

    // Companies are shared: everyone sees them.
    await createAccount(db, sara, { name: "Sadia Textiles" });
    for (const who of [admin, manager, ali, sara]) {
      const { rows } = await listRecords(db, who, { type: "account" });
      expect(rows.map((r) => r.name)).toEqual(["Sadia Textiles"]);
    }
  });

  test("someone else's record can't be opened, changed, searched or logged on", async ({ db }) => {
    const { ali, sara, leads } = await setUp(db);
    await expect(getLead(db, ali, leads.sara.id)).rejects.toThrow(NotFoundError);
    await expect(updateLead(db, ali, { id: leads.sara.id, lastName: "X" })).rejects.toThrow(
      NotFoundError,
    );
    expect((await searchEverything(db, ali, { q: "Sadia" })).leads).toEqual([]);
    expect((await searchEverything(db, sara, { q: "Sadia" })).leads).toHaveLength(1);
    await expect(
      logActivity(db, ali, {
        type: "note",
        record: { type: "lead", id: leads.sara.id },
        body: "x",
      }),
    ).rejects.toThrow(ValidationError);
  });

  test("timeline and tasks follow their record", async ({ db }) => {
    const { admin, manager, ali, sara, leads } = await setUp(db);
    const record = { type: "lead", id: leads.sara.id } as const;
    await logActivity(db, sara, { type: "note", record, body: "Sara's note" });
    await createTask(db, sara, { title: "Call Sadia", due: "2030-01-01T10:00", record });
    await createTask(db, ali, { title: "Ali's own", due: "2030-01-01T10:00" });

    const notes = async (who: Member) =>
      (await listTimeline(db, who, { record })).entries.map((e) => e.body);
    expect(await notes(sara)).toEqual(["Sara's note"]);
    expect(await notes(admin)).toEqual(["Sara's note"]);
    expect(await notes(ali)).toEqual([]);
    expect(await notes(manager)).toEqual([]);

    const titles = async (who: Member) =>
      (await listTasks(db, who, { view: "upcoming", mine: false })).map((t) => t.title).sort();
    expect(await titles(admin)).toEqual(["Ali's own", "Call Sadia"]);
    expect(await titles(manager)).toEqual(["Ali's own"]);
    expect(await titles(ali)).toEqual(["Ali's own"]);
    expect(await titles(sara)).toEqual(["Call Sadia"]);
  });

  test("joining a manager's team shows them your records", async ({ db }) => {
    const { admin, manager, sara, membershipOf } = await setUp(db);
    expect(await leadNames(db, manager)).not.toContain("Sadia");
    await setManager(db, admin, {
      membershipId: await membershipOf(sara),
      managerId: manager.userId,
    });
    expect(await leadNames(db, manager)).toContain("Sadia");
    // Only someone with the manager role can be a manager.
    await expect(
      setManager(db, admin, { membershipId: await membershipOf(manager), managerId: sara.userId }),
    ).rejects.toThrow("Choose someone with the manager role.");
  });

  test("a manager's import skips people they can't see instead of adding them again", async ({
    db,
  }) => {
    const { manager } = await setUp(db);
    const store = new MemoryFileStore();
    const sheet = await uploadImport(
      db,
      manager,
      { fileName: "leads.csv" },
      new TextEncoder().encode("First name,Email\nSadia,sadia@example.test\nNew,new@example.test"),
      store,
    );
    const { mapping } = await importMappingSuggestion(db, manager, { id: sheet.id });
    await saveImportMapping(db, manager, { id: sheet.id, target: "lead", mapping });
    const checked = await checkImport(db, manager, { id: sheet.id }, store);
    expect(checked.counts).toMatchObject({ new: 1, skip: 1 });
    const { rows } = await listImportRows(db, manager, { id: sheet.id, action: "skip" });
    expect(rows[0]?.note).toBe("Already in Leadline as someone else's lead, which you can't see.");
    expect(rows[0]?.recordId).toBeNull();
    const [sadia] = await db
      .select()
      .from(schema.leads)
      .where(eq(schema.leads.emailNormalized, "sadia@example.test"));
    expect(sadia).toBeDefined();
  });
});
