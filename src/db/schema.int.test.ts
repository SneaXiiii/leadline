import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { schema } from "@/db";
import { rejectedBy, test } from "@/test/db";
import { makeLead, makeSource, makeUser, makeWorkspace } from "@/test/factories";

const { leads, activities, notes, tasks, leadSourceLinks, syncJobs, syncConflicts } = schema;

describe("leads", () => {
  test("start at version 1 with status New and an empty custom object", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const lead = await makeLead(db, workspace.id, {
      phone: "+923001234567",
      email: "sara@example.com",
      custom: { City: "Lahore", Budget: 5000 },
    });
    expect(lead).toMatchObject({ version: 1, status: "New", phone: "+923001234567" });
    expect(lead.custom).toEqual({ City: "Lahore", Budget: 5000 });
    expect((await makeLead(db, workspace.id)).custom).toEqual({});
  });

  test("reject bad rows", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const bad = (values: Partial<typeof leads.$inferInsert>) =>
      rejectedBy(db, (tx) => makeLead(tx, workspace.id, values));

    expect(await bad({ phone: "0300 1234567" })).toBe("leads_phone_e164");
    expect(await bad({ phone: "+0123456789" })).toBe("leads_phone_e164");
    expect(await bad({ email: "Sara@Example.com" })).toBe("leads_email_lowercase");
    expect(await bad({ status: "  " })).toBe("leads_status_not_blank");
    expect(await bad({ version: 0 })).toBe("leads_version_positive");
    expect(await bad({ custom: ["not", "an", "object"] as never })).toBe("leads_custom_is_object");
    expect(await bad({ workspaceId: crypto.randomUUID() })).toBe(
      "leads_workspace_id_workspaces_id_fk",
    );
  });
});

describe("activities", () => {
  test("can be added but never updated", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const lead = await makeLead(db, workspace.id);
    const [activity] = await db
      .insert(activities)
      .values({
        workspaceId: workspace.id,
        leadId: lead.id,
        type: "call",
        data: { outcome: "No answer" },
      })
      .returning();

    const update = await rejectedBy(db, (tx) =>
      tx
        .update(activities)
        .set({ data: { outcome: "Answered" } })
        .where(eq(activities.id, activity.id)),
    );
    expect(update).toBe("activities_append_only");

    const [stored] = await db.select().from(activities).where(eq(activities.id, activity.id));
    expect(stored.data).toEqual({ outcome: "No answer" });
  });

  test("reject an unknown type and a lead from another workspace", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const other = await makeWorkspace(db, "Other");
    const lead = await makeLead(db, workspace.id);

    const unknownType = await rejectedBy(db, (tx) =>
      tx.insert(activities).values({
        workspaceId: workspace.id,
        leadId: lead.id,
        type: "fax" as never,
      }),
    );
    expect(unknownType).toMatch(/invalid input value for enum activity_type/);

    const crossWorkspace = await rejectedBy(db, (tx) =>
      tx.insert(activities).values({ workspaceId: other.id, leadId: lead.id, type: "note" }),
    );
    expect(crossWorkspace).toBe("activities_lead_fk");
  });

  test("go away with their lead", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const lead = await makeLead(db, workspace.id);
    await db
      .insert(activities)
      .values({ workspaceId: workspace.id, leadId: lead.id, type: "import" });
    await db.delete(leads).where(eq(leads.id, lead.id));
    expect(await db.select().from(activities)).toEqual([]);
  });
});

describe("notes", () => {
  test("need an author and a body", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const lead = await makeLead(db, workspace.id);
    const author = await makeUser(db);
    const base = { workspaceId: workspace.id, leadId: lead.id, authorId: author.id };

    await db.insert(notes).values({ ...base, body: "Asked to call back on Monday" });
    expect(await rejectedBy(db, (tx) => tx.insert(notes).values({ ...base, body: " " }))).toBe(
      "notes_body_not_blank",
    );
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(notes).values({ ...base, authorId: crypto.randomUUID(), body: "Hi" }),
      ),
    ).toBe("notes_author_id_users_id_fk");
  });
});

describe("tasks", () => {
  test("a lead can have only one open callback", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const lead = await makeLead(db, workspace.id);
    const rep = await makeUser(db);
    const callback = {
      workspaceId: workspace.id,
      leadId: lead.id,
      assigneeId: rep.id,
      kind: "callback" as const,
      dueAt: new Date("2026-12-01T10:00:00Z"),
      timezone: "Asia/Karachi",
    };

    const [first] = await db.insert(tasks).values(callback).returning();
    expect(await rejectedBy(db, (tx) => tx.insert(tasks).values(callback))).toBe(
      "tasks_one_open_callback_per_lead",
    );

    // A follow-up alongside it is fine, and so is a new callback once the first is done.
    await db.insert(tasks).values({ ...callback, kind: "follow_up" });
    await db.update(tasks).set({ status: "done" }).where(eq(tasks.id, first.id));
    await db.insert(tasks).values(callback);
  });
});

describe("source links and sync", () => {
  test("a lead links to a source row once, by a unique crm_id", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const source = await makeSource(db, workspace.id);
    const lead = await makeLead(db, workspace.id);
    const otherLead = await makeLead(db, workspace.id);
    const base = { workspaceId: workspace.id, sourceId: source.id };

    const [link] = await db
      .insert(leadSourceLinks)
      .values({ ...base, leadId: lead.id })
      .returning();
    expect(link.crmId).toMatch(/^[0-9a-f-]{36}$/);

    expect(
      await rejectedBy(db, (tx) => tx.insert(leadSourceLinks).values({ ...base, leadId: lead.id })),
    ).toBe("lead_source_links_source_lead_unique");
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(leadSourceLinks).values({ ...base, leadId: otherLead.id, crmId: link.crmId }),
      ),
    ).toBe("lead_source_links_source_crm_id_unique");
  });

  test("a source from another workspace is refused", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const other = await makeWorkspace(db, "Other");
    const foreignSource = await makeSource(db, other.id);
    const lead = await makeLead(db, workspace.id);
    const base = { workspaceId: workspace.id, sourceId: foreignSource.id, leadId: lead.id };

    expect(await rejectedBy(db, (tx) => tx.insert(leadSourceLinks).values(base))).toBe(
      "lead_source_links_source_fk",
    );
    expect(await rejectedBy(db, (tx) => tx.insert(syncJobs).values({ ...base, payload: {} }))).toBe(
      "sync_jobs_source_fk",
    );
  });

  test("sync jobs start pending and reject bad values", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const source = await makeSource(db, workspace.id);
    const lead = await makeLead(db, workspace.id);
    const base = { workspaceId: workspace.id, sourceId: source.id, leadId: lead.id };

    const [job] = await db
      .insert(syncJobs)
      .values({ ...base, payload: { status: "Contacted" } })
      .returning();
    expect(job).toMatchObject({ status: "pending", attempts: 0 });

    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(syncJobs).values({ ...base, payload: {}, attempts: -1 }),
      ),
    ).toBe("sync_jobs_attempts_not_negative");
  });

  test("one open conflict per cell, and resolving needs a choice", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const source = await makeSource(db, workspace.id);
    const lead = await makeLead(db, workspace.id);
    const conflict = {
      workspaceId: workspace.id,
      sourceId: source.id,
      leadId: lead.id,
      field: "status",
      crmValue: "Contacted",
      sheetValue: "Won",
    };

    const [first] = await db.insert(syncConflicts).values(conflict).returning();
    expect(await rejectedBy(db, (tx) => tx.insert(syncConflicts).values(conflict))).toBe(
      "sync_conflicts_one_open_per_cell",
    );
    expect(
      await rejectedBy(db, (tx) =>
        tx.update(syncConflicts).set({ status: "resolved" }).where(eq(syncConflicts.id, first.id)),
      ),
    ).toBe("sync_conflicts_resolution_matches_status");

    await db
      .update(syncConflicts)
      .set({ status: "resolved", resolution: "sheet", resolvedAt: new Date() })
      .where(eq(syncConflicts.id, first.id));
    await db.insert(syncConflicts).values(conflict);
  });
});
