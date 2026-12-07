import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser, readFixture } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors.ts";
import { MemoryFileStore, type FileStore } from "../providers/file-store.ts";
import { ReplayHttpClient, type RecordedResponse } from "../providers/http.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { MAX_IMPORT_BYTES } from "../schemas/imports.ts";
import { getImport, importGoogleSheet, uploadImport } from "./imports.ts";

const encode = (text: string) => new TextEncoder().encode(text);

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await memberOf(db, user.id);
  const roles: Partial<Record<"manager" | "member", Member>> = {};
  for (const role of ["manager", "member"] as const) {
    const person = await createUser(db);
    await addMember(db, workspaceId, person.id, role);
    roles[role] = await memberOf(db, person.id);
  }
  const { manager, member } = roles;
  if (!manager || !member) throw new Error("no roles");
  return { admin, manager, member, store: new MemoryFileStore() };
}

const importCount = (db: Transaction, workspaceId: string) =>
  db.$count(schema.imports, eq(schema.imports.workspaceId, workspaceId));

describe("imports (task 4.4)", () => {
  test("oversized and wrong-type files are refused, and nothing is kept", async ({ db }) => {
    const { admin, store } = await setUp(db);
    const upload = (fileName: string, bytes: Uint8Array) =>
      uploadImport(db, admin, { fileName }, bytes, store);
    const csv = readFixture("clean-leads.csv");
    const xlsx = readFixture("multi-tab.xlsx");

    const oversized = new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x61);
    await expect(upload("big.csv", oversized)).rejects.toThrow("Sheets can be up to 20 MB.");
    await expect(upload("empty.csv", new Uint8Array())).rejects.toThrow("That file is empty.");

    const refusals: [string, Uint8Array, string][] = [
      ["leads.pdf", encode("%PDF-1.7 ..."), "Upload a .csv or .xlsx file."],
      ["leads.xls", Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]), "Old .xls files can't be read."],
      ["leads.csv", encode("%PDF-1.7\n%âã\n1 0 obj"), "isn't a real .csv file"],
      ["leads.csv", Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]), "isn't a real .csv"],
      ["leads.csv", xlsx, "really a .xlsx file, but it's named .csv"],
      ["leads.xlsx", csv, "really a .csv file, but it's named .xlsx"],
      ["notes.xlsx", readFixture("multi-tab.xlsx").slice(0, 200), "isn't a real .xlsx"],
      ["one-line.csv", encode("just a title\n"), "There are no rows to import"],
    ];
    for (const [name, bytes, message] of refusals) {
      await expect(upload(name, bytes), name).rejects.toThrow(message);
    }
    await expect(upload("x.csv", oversized)).rejects.toThrow(ValidationError);
    expect(await importCount(db, admin.workspaceId)).toBe(0);
    expect(store.files.size).toBe(0);
  });

  test("a CSV and a workbook are stored with their headers and row counts", async ({ db }) => {
    const { admin, manager, store } = await setUp(db);
    const csv = await uploadImport(
      db,
      admin,
      { fileName: "clean-leads.csv" },
      readFixture("clean-leads.csv"),
      store,
    );
    expect(csv).toMatchObject({
      source: "file",
      fileType: "csv",
      tabs: [],
      tab: null,
      headerRow: 1,
      totalRows: 200,
      status: "uploaded",
    });
    expect(csv.headers).toContain("Email");

    // Managers import too; a workbook opens on its first tab with a table.
    const book = await uploadImport(
      db,
      manager,
      { fileName: "multi-tab.xlsx" },
      readFixture("multi-tab.xlsx"),
      store,
    );
    expect(book).toMatchObject({
      fileType: "xlsx",
      tabs: ["Read me", "Leads", "Contacts", "Archive"],
      tab: "Leads",
      totalRows: 80,
    });

    const [row] = await db.select().from(schema.imports).where(eq(schema.imports.id, csv.id));
    expect(row?.storagePath).toBe(`${admin.workspaceId}/${csv.id}.csv`);
    expect(store.files.get(row?.storagePath ?? "")?.bytes).toEqual(readFixture("clean-leads.csv"));
    expect(await getImport(db, admin, { id: book.id })).toEqual(book);
  });

  test("members can't import; other workspaces can't see an import", async ({ db }) => {
    const { admin, member, store } = await setUp(db);
    await expect(
      uploadImport(db, member, { fileName: "a.csv" }, readFixture("clean-leads.csv"), store),
    ).rejects.toThrow(ForbiddenError);
    const saved = await uploadImport(
      db,
      admin,
      { fileName: "a.csv" },
      readFixture("clean-leads.csv"),
      store,
    );
    // Members can see it (RLS select), but not start one by going around the service.
    expect((await getImport(db, member, { id: saved.id })).id).toBe(saved.id);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.userId, (as) =>
        as.insert(schema.imports).values({
          workspaceId: member.workspaceId,
          createdBy: member.userId,
          source: "file",
          fileName: "x.csv",
          fileType: "csv",
          sizeBytes: 1,
          storagePath: "x",
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);

    const stranger = await setUp(db);
    await expect(getImport(db, stranger.admin, { id: saved.id })).rejects.toThrow(NotFoundError);
  });

  test("import rows: managers write them, members only read, other workspaces see none", async ({
    db,
  }) => {
    const { admin, manager, member, store } = await setUp(db);
    const saved = await uploadImport(
      db,
      admin,
      { fileName: "a.csv" },
      readFixture("clean-leads.csv"),
      store,
    );
    const rowFor = (by: Member, rowNumber: number) => ({
      workspaceId: by.workspaceId,
      importId: saved.id,
      createdBy: by.userId,
      rowNumber,
      cells: ["Ayesha", "ayesha@example.test"],
    });
    await withUser(db, manager.userId, (as) =>
      as.insert(schema.importRows).values(rowFor(manager, 2)),
    );
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.userId, (as) => as.insert(schema.importRows).values(rowFor(member, 3))),
    );
    expect(refused).toMatch(/row-level security/);

    const visibleTo = (userId: string) =>
      withUser(db, userId, (as) =>
        as
          .select({ id: schema.importRows.id })
          .from(schema.importRows)
          .where(eq(schema.importRows.importId, saved.id)),
      );
    expect(await visibleTo(member.userId)).toHaveLength(1);
    const stranger = await setUp(db);
    expect(await visibleTo(stranger.admin.userId)).toHaveLength(0);

    // Once the import has run, nobody deletes its rows: they're what make undo possible.
    const deleteAs = (userId: string) =>
      withUser(db, userId, (as) =>
        as
          .delete(schema.importRows)
          .where(eq(schema.importRows.importId, saved.id))
          .returning({ id: schema.importRows.id }),
      );
    await db.update(schema.imports).set({ status: "done" }).where(eq(schema.imports.id, saved.id));
    expect(await deleteAs(admin.userId)).toHaveLength(0);
    // Before it runs, an importer may replace them (checking again, task 4.6); a member can't.
    await db.update(schema.imports).set({ status: "ready" }).where(eq(schema.imports.id, saved.id));
    expect(await deleteAs(member.userId)).toHaveLength(0);
    expect(await deleteAs(manager.userId)).toHaveLength(1);
  });

  test("if the file can't be stored, the import isn't kept either", async ({ db }) => {
    const { admin } = await setUp(db);
    const broken: FileStore = {
      put: () => Promise.reject(new Error("storage is down")),
      get: () => Promise.reject(new Error("storage is down")),
      signedUrl: () => Promise.reject(new Error("storage is down")),
    };
    await expect(
      uploadImport(db, admin, { fileName: "a.csv" }, readFixture("clean-leads.csv"), broken),
    ).rejects.toThrow("storage is down");
    expect(await importCount(db, admin.workspaceId)).toBe(0);
  });

  test("a Google Sheet shared by link becomes an import", async ({ db }) => {
    const { admin, store } = await setUp(db);
    const { responses } = JSON.parse(
      new TextDecoder().decode(readFixture("google-sheets-responses.json")),
    ) as { responses: Record<string, RecordedResponse> };
    const link = "https://docs.google.com/spreadsheets/d/1SharedSheet_abcdefghij/edit#gid=0";
    const sheet = await importGoogleSheet(
      db,
      admin,
      { link },
      { files: store, http: new ReplayHttpClient(responses) },
    );
    expect(sheet).toMatchObject({
      source: "google_sheet",
      fileName: "Google Sheet.csv",
      fileType: "csv",
      totalRows: 3,
    });
    const [row] = await db.select().from(schema.imports).where(eq(schema.imports.id, sheet.id));
    expect(row?.sourceUrl).toBe(link);
  });
});
