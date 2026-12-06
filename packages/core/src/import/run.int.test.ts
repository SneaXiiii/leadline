import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser, readFixture } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, asc, eq, isNull } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createFieldDefinition } from "../custom-fields/definitions.ts";
import { ConflictError, ForbiddenError } from "../errors.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { createLead } from "../records/leads.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { chooseImportTab, uploadImport } from "./imports.ts";
import { importMappingSuggestion, saveImportMapping } from "./mapping.ts";
import { checkImport, runImport } from "./run.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await memberOf(db, user.id);
  const store = new MemoryFileStore();
  /** Uploads a sheet, maps it as guessed (or with `mapping`), and checks it. */
  const prepare = async (
    fileName: string,
    bytes: Uint8Array,
    options: { target?: "lead" | "contact"; tab?: string; mapping?: Record<string, string> } = {},
  ) => {
    const sheet = await uploadImport(db, admin, { fileName }, bytes, store);
    if (options.tab) await chooseImportTab(db, admin, { id: sheet.id, tab: options.tab }, store);
    const target = options.target ?? "lead";
    const guess = await importMappingSuggestion(db, admin, { id: sheet.id, target });
    await saveImportMapping(db, admin, {
      id: sheet.id,
      target,
      mapping: options.mapping ?? guess.mapping,
    });
    return checkImport(db, admin, { id: sheet.id }, store);
  };
  return { admin, store, prepare };
}

const activeLeads = (db: Transaction, workspaceId: string) =>
  db.$count(
    schema.leads,
    and(eq(schema.leads.workspaceId, workspaceId), isNull(schema.leads.archivedAt)),
  );
const rowsOf = (db: Transaction, importId: string) =>
  db
    .select()
    .from(schema.importRows)
    .where(eq(schema.importRows.importId, importId))
    .orderBy(asc(schema.importRows.rowNumber));

describe("matching and running an import (task 4.6)", () => {
  test("importing the same file twice updates, never duplicates", async ({ db }) => {
    const { admin, prepare } = await setUp(db);
    const csv = readFixture("clean-leads.csv");

    const first = await prepare("clean-leads.csv", csv);
    expect(first).toMatchObject({ status: "ready" });
    expect((await rowsOf(db, first.id)).every((r) => r.action === "new")).toBe(true);
    const done = await runImport(db, admin, { id: first.id });
    expect(done).toMatchObject({ status: "done" });
    expect(await activeLeads(db, admin.workspaceId)).toBe(200);
    const [margie] = await db
      .select()
      .from(schema.leads)
      .where(eq(schema.leads.emailNormalized, "margie.mitchell.0@glaring-issue.pk"));
    expect(margie).toMatchObject({
      firstName: "Margie",
      lastName: "Mitchell",
      companyName: "Johnston - Dibbert",
      phoneE164: "+923000000000",
      source: "Cold call",
    });
    const firstRows = await rowsOf(db, first.id);
    expect(firstRows[0]).toMatchObject({ recordType: "lead", recordId: margie?.id });

    // The same file again: every row matches the lead it made, and nothing is new.
    const again = await prepare("clean-leads.csv", csv);
    const againRows = await rowsOf(db, again.id);
    expect(againRows.map((r) => r.action)).toEqual(Array(200).fill("skip"));
    expect(againRows[0]).toMatchObject({
      recordId: margie?.id,
      note: "Nothing new for this lead.",
    });
    await runImport(db, admin, { id: again.id });
    expect(await activeLeads(db, admin.workspaceId)).toBe(200);

    // Changed values update the lead they match, by email or by phone in another format.
    const lines = decode(csv).split("\n");
    lines[1] =
      "Margie,Mitchell,Johnston - Dibbert,margie.mitchell.0@glaring-issue.pk,0300 0000000,Karachi,Referral,2026-08-08";
    const [, second = ""] = lines.slice(1);
    const cells = second.split(",");
    cells[3] = "new.address@example.test";
    cells[4] = cells[4]?.replace("+92", "0") ?? "";
    lines[2] = cells.join(",");
    const changed = await prepare("clean-leads.csv", encode(lines.join("\n")));
    const changedRows = await rowsOf(db, changed.id);
    expect(changedRows.slice(0, 2)).toMatchObject([
      { action: "update", note: "Updates source." },
      { action: "update", note: "Updates email." },
    ]);
    expect(changedRows.filter((r) => r.action === "skip")).toHaveLength(198);

    const finished = await runImport(db, admin, { id: changed.id });
    expect(await activeLeads(db, admin.workspaceId)).toBe(200);
    const [updated] = await db
      .select()
      .from(schema.leads)
      .where(eq(schema.leads.id, margie?.id ?? ""));
    expect(updated).toMatchObject({ source: "Referral", phoneE164: "+923000000000", version: 2 });
    const [kept] = await rowsOf(db, finished.id);
    expect(kept?.previousValues).toEqual({ source: "Cold call" });
  });

  test("a messy sheet: repeats within the file are skipped, bad phones kept and flagged", async ({
    db,
  }) => {
    const { admin, prepare } = await setUp(db);
    const sheet = await prepare("messy-leads.csv", readFixture("messy-leads.csv"));
    const rows = await rowsOf(db, sheet.id);
    const count = (action: string) => rows.filter((r) => r.action === action).length;
    expect({ new: count("new"), skip: count("skip"), error: count("error") }).toEqual({
      new: 110,
      skip: 10,
      error: 0,
    });
    expect(
      rows
        .filter((r) => r.action === "skip")
        .every((r) => r.note?.startsWith("The same person as row")),
    ).toBe(true);

    await runImport(db, admin, { id: sheet.id });
    expect(await activeLeads(db, admin.workspaceId)).toBe(110);
    const flagged = await db.$count(
      schema.leads,
      and(eq(schema.leads.workspaceId, admin.workspaceId), eq(schema.leads.phoneInvalid, true)),
    );
    expect(flagged).toBe(3);
  });

  test("contacts: a full name is split and companies are linked by name", async ({ db }) => {
    const { admin, prepare } = await setUp(db);
    const sheet = await prepare("multi-tab.xlsx", readFixture("multi-tab.xlsx"), {
      target: "contact",
      tab: "Contacts",
    });
    expect(sheet.totalRows).toBe(60);
    await runImport(db, admin, { id: sheet.id });
    const contacts = await db
      .select({ contact: schema.contacts, company: schema.accounts.name })
      .from(schema.contacts)
      .leftJoin(schema.accounts, eq(schema.accounts.id, schema.contacts.accountId))
      .where(eq(schema.contacts.workspaceId, admin.workspaceId));
    expect(contacts).toHaveLength(60);
    expect(contacts.every((c) => c.contact.firstName && c.company)).toBe(true);
    const names = new Set(contacts.map((c) => c.company?.toLowerCase()));
    expect(
      await db.$count(schema.accounts, eq(schema.accounts.workspaceId, admin.workspaceId)),
    ).toBe(names.size);
  });

  test("errors: no name, a bad custom value; an existing lead is matched by phone", async ({
    db,
  }) => {
    const { admin, prepare } = await setUp(db);
    await createFieldDefinition(db, admin, { recordType: "lead", label: "Seats", type: "number" });
    const existing = await createLead(db, admin, { firstName: "Bilal", phone: "+92 321 7654321" });
    const sheet = await prepare(
      "few.csv",
      encode(
        [
          "Name,Email,Phone,Seats",
          ",nobody@example.test,,",
          "Hina Aslam,hina@example.test,,lots",
          "Bilal Shah,,0321-7654321,4",
          "Zara,zara@example.test,,",
        ].join("\n"),
      ),
    );
    const rows = await rowsOf(db, sheet.id);
    expect(rows.map((r) => r.action)).toEqual(["error", "error", "update", "new"]);
    expect(rows[0]?.errors[0]?.message).toContain("No name or company");
    expect(rows[1]?.errors[0]?.field).toBe("customFields.seats");
    expect(rows[2]).toMatchObject({
      recordId: existing.id,
      note: "Updates last name and custom fields.",
    });

    // Errors are left out when the import runs.
    const done = await runImport(db, admin, { id: sheet.id });
    expect(done.status).toBe("done");
    const [bilal] = await db.select().from(schema.leads).where(eq(schema.leads.id, existing.id));
    expect(bilal).toMatchObject({ lastName: "Shah", customFields: { seats: 4 } });
    expect(await activeLeads(db, admin.workspaceId)).toBe(2);
  });

  test("checking again replaces the rows; runs only once, after a check, by importers", async ({
    db,
  }) => {
    const { admin, store, prepare } = await setUp(db);
    const sheet = await prepare("clean-leads.csv", readFixture("clean-leads.csv"));
    await checkImport(db, admin, { id: sheet.id }, store);
    expect(await rowsOf(db, sheet.id)).toHaveLength(200);

    const person = await createUser(db);
    await addMember(db, admin.workspaceId, person.id, "member");
    const member = await memberOf(db, person.id);
    await expect(runImport(db, member, { id: sheet.id })).rejects.toThrow(ForbiddenError);
    await expect(checkImport(db, member, { id: sheet.id }, store)).rejects.toThrow(ForbiddenError);

    const unchecked = await uploadImport(
      db,
      admin,
      { fileName: "a.csv" },
      readFixture("clean-leads.csv"),
      store,
    );
    await expect(runImport(db, admin, { id: unchecked.id })).rejects.toThrow(
      "Check the rows before importing them.",
    );
    await expect(checkImport(db, admin, { id: unchecked.id }, store)).rejects.toThrow(
      "Choose where each column goes",
    );

    await runImport(db, admin, { id: sheet.id });
    await expect(runImport(db, admin, { id: sheet.id })).rejects.toThrow(ConflictError);
    await expect(checkImport(db, admin, { id: sheet.id }, store)).rejects.toThrow(ConflictError);
  });
});
