import { and, asc, eq, inArray } from "drizzle-orm";
import { describe, expect } from "vitest";
import { schema, type Db } from "@/db";
import { seed } from "@/db/seed";
import { findAppUser, type AppUser, type Role } from "@/lib/auth/users";
import { ForbiddenError } from "@/lib/errors";
import { test } from "@/test/db";
import { makeLead, makeMember, makeSource, makeWorkspace } from "@/test/factories";
import {
  countDuplicateGroups,
  dismissDuplicateGroup,
  listDuplicateGroups,
  mergeLeads,
} from "./duplicates";

const { leads, users, activities, notes, tasks, leadSourceLinks } = schema;
const NOW = new Date("2026-11-12T10:00:00Z");

async function member(db: Db, role: Role, workspaceId: string): Promise<AppUser> {
  return (await findAppUser(db, (await makeMember(db, workspaceId, role)).id))!;
}

async function seededManager(db: Db): Promise<AppUser> {
  const [row] = await db.select().from(users).where(eq(users.email, "manager@leadline.test"));
  return (await findAppUser(db, row.id))!;
}

const historyOf = (db: Db, leadId: string) =>
  db
    .select()
    .from(activities)
    .where(eq(activities.leadId, leadId))
    .orderBy(asc(activities.occurredAt), asc(activities.id));

describe("duplicate detection on seeded data", () => {
  test("every phone and email shared by seeded leads is flagged, and nothing else", async ({
    db,
  }) => {
    const { workspaceId } = await seed(db, { leads: 600, reps: 3 });
    const manager = await seededManager(db);

    // Work out the expected groups the slow, obvious way.
    const all = await db.select().from(leads).where(eq(leads.workspaceId, workspaceId));
    const expected = new Map<string, string[]>();
    for (const field of ["phone", "email"] as const) {
      const byValue = new Map<string, string[]>();
      for (const lead of all) {
        const value = lead[field];
        if (value) byValue.set(value, [...(byValue.get(value) ?? []), lead.id]);
      }
      for (const [value, ids] of byValue) {
        if (ids.length > 1) expected.set(`${field}:${value}`, ids.sort());
      }
    }
    // The seed repeats about 3% of phones and emails.
    expect(expected.size).toBeGreaterThan(5);

    const { total, groups } = await listDuplicateGroups(db, manager, { limit: 100 });
    expect(total).toBe(expected.size);
    expect(await countDuplicateGroups(db, workspaceId)).toBe(expected.size);
    const found = new Map(
      groups.map((group) => [
        `${group.field}:${group.value}`,
        group.leads.map((lead) => lead.id).sort(),
      ]),
    );
    expect(found).toEqual(expected);
    for (const group of groups) {
      expect(group.leads.length).toBeGreaterThan(1);
      for (const lead of group.leads) expect(lead[group.field]).toBe(group.value);
    }
  });

  test("merging a seeded duplicate keeps all history from both leads", async ({ db }) => {
    await seed(db, { leads: 600, reps: 3 });
    const manager = await seededManager(db);
    const { groups } = await listDuplicateGroups(db, manager, { limit: 100 });
    // A pair where both leads have been worked, so there is real history on each side.
    const group = groups.find(
      (g) => g.leads.length === 2 && g.leads.every((lead) => lead.activityCount > 1),
    )!;
    expect(group).toBeDefined();
    const [keep, other] = group.leads;

    const before = {
      keep: await historyOf(db, keep.id),
      other: await historyOf(db, other.id),
      notes: await db
        .select()
        .from(notes)
        .where(inArray(notes.leadId, [keep.id, other.id])),
      tasks: await db
        .select()
        .from(tasks)
        .where(inArray(tasks.leadId, [keep.id, other.id])),
    };
    const [otherLead] = await db.select().from(leads).where(eq(leads.id, other.id));
    const [keepLead] = await db.select().from(leads).where(eq(leads.id, keep.id));

    const merged = await mergeLeads(db, manager, { keepId: keep.id, mergeIds: [other.id] }, NOW);

    // The other lead is gone, and nothing points at it any more.
    expect(await db.select().from(leads).where(eq(leads.id, other.id))).toEqual([]);
    expect(await historyOf(db, other.id)).toEqual([]);

    // Every activity from both leads is on the kept lead, unchanged apart from id and lead.
    const after = await historyOf(db, keep.id);
    const essence = (rows: typeof after) =>
      rows
        .map(({ actorId, type, data, occurredAt }) =>
          JSON.stringify({ actorId, type, data, occurredAt }),
        )
        .sort();
    const mergeActivity = after.filter((activity) => activity.type === "merge");
    expect(mergeActivity).toHaveLength(1);
    expect(essence(after.filter((activity) => activity.type !== "merge"))).toEqual(
      essence([...before.keep, ...before.other]),
    );
    expect(after).toHaveLength(before.keep.length + before.other.length + 1);

    // The merge itself is on record: who, when, and what the removed lead looked like.
    expect(mergeActivity[0]).toMatchObject({ actorId: manager.id, occurredAt: NOW });
    expect(mergeActivity[0].data).toMatchObject({
      mergedLeads: [
        { id: other.id, name: otherLead.name, phone: otherLead.phone, email: otherLead.email },
      ],
    });

    // Notes and callbacks moved across.
    const notesAfter = await db.select().from(notes).where(eq(notes.leadId, keep.id));
    expect(notesAfter.map((note) => note.id).sort()).toEqual(
      before.notes.map((note) => note.id).sort(),
    );
    const tasksAfter = await db.select().from(tasks).where(eq(tasks.leadId, keep.id));
    expect(tasksAfter.map((task) => task.id).sort()).toEqual(
      before.tasks.map((task) => task.id).sort(),
    );

    // The group no longer shows up, and the kept lead moved to a new version.
    expect(merged.version).toBe(keepLead.version + 1);
    expect(merged.name).toBe(keepLead.name);
    const remaining = await listDuplicateGroups(db, manager, { limit: 100 });
    expect(remaining.groups.some((g) => g.field === group.field && g.value === group.value)).toBe(
      false,
    );
    expect(remaining.total).toBeLessThan(groups.length);
  });
});

describe("merge rules", () => {
  async function setup(db: Db) {
    const workspace = await makeWorkspace(db);
    const manager = await member(db, "manager", workspace.id);
    const rep = await member(db, "rep", workspace.id);
    return { workspace, manager, rep };
  }

  test("the kept lead keeps its values and only fills its gaps from the others", async ({ db }) => {
    const { workspace, manager, rep } = await setup(db);
    const keep = await makeLead(db, workspace.id, {
      name: "Sara Khan",
      phone: "+923001234567",
      email: null,
      company: null,
      status: "Interested",
      custom: { City: "Lahore" },
      review: { email: { raw: "sara@", problem: "Not a valid email address" } },
      createdAt: new Date("2026-10-01T00:00:00Z"),
    });
    const other = await makeLead(db, workspace.id, {
      name: "S. Khan",
      phone: "+923001234567",
      email: "sara.khan@example.com",
      company: "Indus Textiles",
      status: "New",
      ownerId: rep.id,
      timezone: "Asia/Karachi",
      custom: { City: "Karachi", Budget: "5000" },
      lastContactedAt: new Date("2026-11-01T00:00:00Z"),
    });

    const merged = await mergeLeads(db, manager, { keepId: keep.id, mergeIds: [other.id] }, NOW);
    expect(merged).toMatchObject({
      id: keep.id,
      name: "Sara Khan",
      phone: "+923001234567",
      email: "sara.khan@example.com",
      company: "Indus Textiles",
      status: "Interested",
      ownerId: rep.id,
      timezone: "Asia/Karachi",
      custom: { City: "Lahore", Budget: "5000" },
      // The bad email no longer needs review: the lead has a good one now.
      review: {},
      version: 2,
      updatedAt: NOW,
    });
    expect(merged.lastContactedAt).toEqual(new Date("2026-11-01T00:00:00Z"));
  });

  test("three leads merge at once; only one callback stays open and sheet links are kept", async ({
    db,
  }) => {
    const { workspace, manager, rep } = await setup(db);
    const [a, b, c] = await Promise.all(
      ["A", "B", "C"].map((name) =>
        makeLead(db, workspace.id, { name, email: "same@example.com" }),
      ),
    );
    const callback = (leadId: string, dueAt: string) =>
      db
        .insert(tasks)
        .values({
          workspaceId: workspace.id,
          leadId,
          assigneeId: rep.id,
          kind: "callback",
          dueAt: new Date(dueAt),
          timezone: "Asia/Karachi",
        })
        .returning();
    const [[late], [early]] = [
      await callback(a.id, "2026-11-20T10:00:00Z"),
      await callback(b.id, "2026-11-15T10:00:00Z"),
    ];
    const sheetOne = await makeSource(db, workspace.id, { name: "One" });
    const sheetTwo = await makeSource(db, workspace.id, { name: "Two" });
    const link = (leadId: string, sourceId: string) =>
      db.insert(leadSourceLinks).values({ workspaceId: workspace.id, leadId, sourceId });
    await link(a.id, sheetOne.id);
    await link(b.id, sheetOne.id); // same sheet as the kept lead
    await link(c.id, sheetTwo.id); // a sheet the kept lead isn't in

    await mergeLeads(db, manager, { keepId: a.id, mergeIds: [b.id, c.id, b.id] }, NOW);

    const left = await db.select().from(leads).where(eq(leads.workspaceId, workspace.id));
    expect(left.map((lead) => lead.id)).toEqual([a.id]);

    const callbacks = await db.select().from(tasks).where(eq(tasks.leadId, a.id));
    expect(callbacks).toHaveLength(2);
    expect(callbacks.find((task) => task.id === early.id)?.status).toBe("open");
    expect(callbacks.find((task) => task.id === late.id)?.status).toBe("cancelled");

    const links = await db.select().from(leadSourceLinks).where(eq(leadSourceLinks.leadId, a.id));
    expect(links.map((row) => row.sourceId).sort()).toEqual([sheetOne.id, sheetTwo.id].sort());

    const [merge] = (await historyOf(db, a.id)).filter((activity) => activity.type === "merge");
    expect(merge.data).toMatchObject({ cancelledCallbacks: 1 });
    expect((merge.data as { mergedLeads: unknown[] }).mergedLeads).toHaveLength(2);
  });

  test("a rep can't see or merge duplicates, and leads in another workspace can't be merged", async ({
    db,
  }) => {
    const { workspace, manager, rep } = await setup(db);
    const a = await makeLead(db, workspace.id, { phone: "+923001234567" });
    const b = await makeLead(db, workspace.id, { phone: "+923001234567" });
    const elsewhere = await makeLead(db, (await makeWorkspace(db)).id, { phone: "+923001234567" });

    await expect(listDuplicateGroups(db, rep)).rejects.toThrow(ForbiddenError);
    await expect(mergeLeads(db, rep, { keepId: a.id, mergeIds: [b.id] }, NOW)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      dismissDuplicateGroup(db, rep, { field: "phone", value: "+923001234567" }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      mergeLeads(db, manager, { keepId: a.id, mergeIds: [elsewhere.id] }, NOW),
    ).rejects.toThrow("no longer exist");
    await expect(mergeLeads(db, manager, { keepId: a.id, mergeIds: [a.id] }, NOW)).rejects.toThrow(
      "Pick at least one lead",
    );
    // Nothing was touched, and the other workspace's lead isn't part of this workspace's group.
    const { groups } = await listDuplicateGroups(db, manager);
    expect(groups).toHaveLength(1);
    expect(groups[0].leads.map((lead) => lead.id).sort()).toEqual([a.id, b.id].sort());
    expect(await db.select().from(leads).where(eq(leads.id, elsewhere.id))).toHaveLength(1);
  });

  test("a dismissed group stops showing up, in that workspace only", async ({ db }) => {
    const { workspace, manager } = await setup(db);
    await makeLead(db, workspace.id, { email: "shared@example.com", phone: "+923001234567" });
    await makeLead(db, workspace.id, { email: "shared@example.com", phone: "+923001234567" });
    expect((await listDuplicateGroups(db, manager)).total).toBe(2);

    await dismissDuplicateGroup(db, manager, { field: "email", value: "shared@example.com" });
    await dismissDuplicateGroup(db, manager, { field: "email", value: "shared@example.com" });
    const { total, groups } = await listDuplicateGroups(db, manager);
    expect(total).toBe(1);
    expect(groups[0]).toMatchObject({ field: "phone", value: "+923001234567" });
    await expect(dismissDuplicateGroup(db, manager, { field: "name", value: "x" })).rejects.toThrow(
      "Unknown group",
    );

    const leftover = await db
      .select()
      .from(leads)
      .where(and(eq(leads.workspaceId, workspace.id), eq(leads.email, "shared@example.com")));
    expect(leftover).toHaveLength(2);
  });
});
