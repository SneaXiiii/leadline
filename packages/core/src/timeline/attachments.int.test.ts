import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { NotFoundError } from "../errors.ts";
import { FakeClock } from "../providers/clock.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { createContact } from "../records/contacts.ts";
import { findMember } from "../workspaces/membership.ts";
import { addAttachment, attachmentUrl } from "./attachments.ts";
import { logActivity } from "./log-activity.ts";
import { listTimeline } from "./timeline.ts";

const clock = new FakeClock("2026-12-04T10:00:00Z");
const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
// "MZ" is how every Windows program starts.
const program = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff]);

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  const contact = await createContact(db, actor, { firstName: "Sara" });
  const entry = await logActivity(
    db,
    actor,
    { type: "email", record: { type: "contact", id: contact.id }, subject: "Quote" },
    { clock },
  );
  return { actor, contact, entry };
}

describe("attachments (task 3.4)", () => {
  test("a disguised executable is refused", async ({ db }) => {
    const { actor, entry } = await setUp(db);
    const store = new MemoryFileStore();
    for (const fileName of ["invoice.pdf", "photo.jpg", "notes.txt", "setup.exe"]) {
      await expect(
        addAttachment(db, actor, { interactionId: entry.id, fileName }, program, store),
      ).rejects.toThrow("That kind of file can't be attached.");
    }
    expect(store.files.size).toBe(0);
    expect(await db.$count(schema.attachments)).toBe(0);
  });

  test("a real PDF is stored with its detected type and shows on the timeline", async ({ db }) => {
    const { actor, contact, entry } = await setUp(db);
    const store = new MemoryFileStore();
    const file = await addAttachment(
      db,
      actor,
      { interactionId: entry.id, fileName: "C:\\Users\\sara\\Quote 2027.pdf" },
      pdf,
      store,
    );
    expect(file).toMatchObject({
      fileName: "Quote 2027.pdf",
      contentType: "application/pdf",
      sizeBytes: pdf.length,
    });
    expect(store.files.get(`${actor.workspaceId}/${file.id}`)?.contentType).toBe("application/pdf");
    const timeline = await listTimeline(db, actor, {
      record: { type: "contact", id: contact.id },
    });
    expect(timeline.entries[0]?.attachments).toEqual([file]);
    expect(await attachmentUrl(db, actor, { id: file.id }, store)).toMatch(/^memory:\/\//);
  });

  test("content that doesn't match the name, empty and oversized files are refused", async ({
    db,
  }) => {
    const { actor, entry } = await setUp(db);
    const store = new MemoryFileStore();
    const upload = (fileName: string, bytes: Uint8Array) =>
      addAttachment(db, actor, { interactionId: entry.id, fileName }, bytes, store);
    await expect(upload("photo.png", pdf)).rejects.toThrow("doesn't match its name");
    await expect(upload("empty.txt", new Uint8Array())).rejects.toThrow("That file is empty.");
    const big = new Uint8Array(25 * 1024 * 1024 + 1).fill(0x41);
    await expect(upload("big.txt", big)).rejects.toThrow("Files can be up to 25 MB.");
  });

  test("if storing the file fails, no attachment row is kept", async ({ db }) => {
    const { actor, entry } = await setUp(db);
    const broken = {
      put: () => Promise.reject(new Error("storage offline")),
      get: () => Promise.reject(new Error("storage offline")),
      signedUrl: () => Promise.reject(new Error("storage offline")),
    };
    await expect(
      addAttachment(db, actor, { interactionId: entry.id, fileName: "a.pdf" }, pdf, broken),
    ).rejects.toThrow("storage offline");
    expect(await db.$count(schema.attachments)).toBe(0);
  });

  test("other workspaces can't attach to or open your files", async ({ db }) => {
    const { actor, entry } = await setUp(db);
    const store = new MemoryFileStore();
    const file = await addAttachment(
      db,
      actor,
      { interactionId: entry.id, fileName: "q.pdf" },
      pdf,
      store,
    );
    const other = await setUp(db);
    await expect(attachmentUrl(db, other.actor, { id: file.id }, store)).rejects.toThrow(
      NotFoundError,
    );
    await expect(
      addAttachment(db, other.actor, { interactionId: entry.id, fileName: "x.pdf" }, pdf, store),
    ).rejects.toThrow(NotFoundError);
    const [row] = await db
      .select({ by: schema.attachments.createdBy })
      .from(schema.attachments)
      .where(eq(schema.attachments.id, file.id));
    expect(row?.by).toBe(actor.userId);
  });
});
