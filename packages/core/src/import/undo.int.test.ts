import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser, readFixture, type FixtureName } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq, isNull } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError } from "../errors.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { IMPORT_JOB, MemoryJobQueue, type JobQueue } from "../providers/jobs.ts";
import { updateLead } from "../records/leads.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { uploadImport } from "./imports.ts";
import { importMappingSuggestion, saveImportMapping } from "./mapping.ts";
import { checkImport, queueImport, runImport, runQueuedImport } from "./run.ts";
import { undoImport } from "./undo.ts";

const encode = (text: string) => new TextEncoder().encode(text);

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  const store = new MemoryFileStore();
  const checked = async (bytes: Uint8Array, by: Member = admin) => {
    const sheet = await uploadImport(db, by, { fileName: "leads.csv" }, bytes, store);
    const { mapping } = await importMappingSuggestion(db, by, { id: sheet.id });
    await saveImportMapping(db, by, { id: sheet.id, target: "lead", mapping });
    return checkImport(db, by, { id: sheet.id }, store);
  };
  return { admin, checked };
}

const fixture = (name: FixtureName) => readFixture(name);
const activeLeads = (db: Transaction, workspaceId: string) =>
  db.$count(
    schema.leads,
    and(eq(schema.leads.workspaceId, workspaceId), isNull(schema.leads.archivedAt)),
  );
const leadByEmail = async (db: Transaction, email: string) => {
  const [lead] = await db
    .select()
    .from(schema.leads)
    .where(eq(schema.leads.emailNormalized, email));
  if (!lead) throw new Error(`no lead ${email}`);
  return lead;
};

describe("undoing an import (task 4.8)", () => {
  test("undo restores previous values, keeps later edits, and archives what was added", async ({
    db,
  }) => {
    const { admin, checked } = await setUp(db);
    const first = await checked(fixture("clean-leads.csv"));
    await runImport(db, admin, { id: first.id });
    expect(await activeLeads(db, admin.workspaceId)).toBe(200);

    // A second sheet changes two leads.
    const lines = new TextDecoder().decode(fixture("clean-leads.csv")).split("\n");
    const [header = "", margie = "", second = ""] = lines;
    const changed = [
      header,
      margie.replace(",Cold call,", ",Referral,"),
      second.replace(/,[^,]+@[^,]+,/, ",changed@example.test,"),
    ];
    const update = await checked(encode(changed.join("\n")));
    expect(update.counts).toMatchObject({ update: 2, new: 0 });
    await runImport(db, admin, { id: update.id });
    const margieLead = await leadByEmail(db, "margie.mitchell.0@glaring-issue.pk");
    expect(margieLead.source).toBe("Referral");

    // Someone fixes the second lead's email by hand after the import.
    const secondLead = await leadByEmail(db, "changed@example.test");
    await updateLead(db, admin, { id: secondLead.id, email: "hand.fixed@example.test" });

    const undone = await undoImport(db, admin, { id: update.id });
    expect(undone).toMatchObject({ archived: 0, restored: 1, keptEdits: 2 });
    expect(undone.import.status).toBe("undone");
    expect((await leadByEmail(db, "margie.mitchell.0@glaring-issue.pk")).source).toBe("Cold call");
    expect((await leadByEmail(db, "hand.fixed@example.test")).id).toBe(secondLead.id);
    await expect(undoImport(db, admin, { id: update.id })).rejects.toThrow("already been undone");

    // Undoing the first import archives the 200 leads it added, with an audit entry each.
    const archived = await undoImport(db, admin, { id: first.id });
    expect(archived).toMatchObject({ archived: 200, restored: 0 });
    expect(await activeLeads(db, admin.workspaceId)).toBe(0);
    const audits = await db.$count(
      schema.auditLog,
      and(
        eq(schema.auditLog.workspaceId, admin.workspaceId),
        eq(schema.auditLog.action, "lead.archived"),
      ),
    );
    expect(audits).toBe(200);
  });

  test("only an import that has run can be undone", async ({ db }) => {
    const { admin, checked } = await setUp(db);
    const ready = await checked(fixture("clean-leads.csv"));
    await expect(undoImport(db, admin, { id: ready.id })).rejects.toThrow(ConflictError);
  });
});

describe("running an import as a job (task 4.8)", () => {
  test("confirming queues the job once; the job runs it as that person", async ({ db }) => {
    const { admin, checked } = await setUp(db);
    const queue = new MemoryJobQueue();
    const sheet = await checked(fixture("clean-leads.csv"));
    const queued = await queueImport(db, admin, { id: sheet.id }, queue);
    expect(queued.status).toBe("queued");
    expect(queue.sent).toEqual([
      { name: IMPORT_JOB, data: { importId: sheet.id, userId: admin.userId } },
    ]);
    await expect(queueImport(db, admin, { id: sheet.id }, queue)).rejects.toThrow(
      "already started",
    );

    await runQueuedImport(db, { importId: sheet.id, userId: admin.userId });
    const [done] = await db.select().from(schema.imports).where(eq(schema.imports.id, sheet.id));
    expect(done).toMatchObject({ status: "done", processedRows: 200 });
    expect(await activeLeads(db, admin.workspaceId)).toBe(200);
  });

  test("if the job can't be sent, the import is ready to confirm again", async ({ db }) => {
    const { admin, checked } = await setUp(db);
    const broken: JobQueue = { send: () => Promise.reject(new Error("queue is down")) };
    const sheet = await checked(fixture("clean-leads.csv"));
    await expect(queueImport(db, admin, { id: sheet.id }, broken)).rejects.toThrow("queue is down");
    const [row] = await db.select().from(schema.imports).where(eq(schema.imports.id, sheet.id));
    expect(row?.status).toBe("ready");
  });

  test("a job for someone who can no longer import fails with a reason", async ({ db }) => {
    const { admin, checked } = await setUp(db);
    const sheet = await checked(fixture("clean-leads.csv"));
    await queueImport(db, admin, { id: sheet.id }, new MemoryJobQueue());
    await db
      .update(schema.memberships)
      .set({ role: "member" })
      .where(eq(schema.memberships.userId, admin.userId));
    await runQueuedImport(db, { importId: sheet.id, userId: admin.userId });
    const [row] = await db.select().from(schema.imports).where(eq(schema.imports.id, sheet.id));
    expect(row).toMatchObject({ status: "failed" });
    expect(row?.failure).toContain("can no longer import");
    expect(await activeLeads(db, admin.workspaceId)).toBe(0);
  });
});
