import { createWorkspaceDefaults, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser, readFixture } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import ExcelJS from "exceljs";
import { describe, expect } from "vitest";
import { ForbiddenError } from "../errors.ts";
import { uploadImport } from "../import/imports.ts";
import { importMappingSuggestion, saveImportMapping } from "../import/mapping.ts";
import { checkImport, runImport } from "../import/run.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { createLead } from "../records/leads.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { exportList, neutralizeCell } from "./export.ts";

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  const store = new MemoryFileStore();
  /** Uploads, maps as guessed and checks a sheet of leads. */
  const check = async (fileName: string, bytes: Uint8Array, by: Member = admin) => {
    const sheet = await uploadImport(db, by, { fileName }, bytes, store);
    const { mapping } = await importMappingSuggestion(db, by, { id: sheet.id, target: "lead" });
    await saveImportMapping(db, by, { id: sheet.id, target: "lead", mapping });
    return checkImport(db, by, { id: sheet.id }, store);
  };
  return { admin, check };
}

const LEAD_COLUMNS = ["name", "company", "email", "phone", "source"];

describe("exporting a list view (task 4.9)", () => {
  test("export then re-import changes nothing, as .csv and as .xlsx", async ({ db }) => {
    const { admin, check } = await setUp(db);
    const first = await check("clean-leads.csv", readFixture("clean-leads.csv"));
    await runImport(db, admin, { id: first.id });

    for (const format of ["csv", "xlsx"] as const) {
      const file = await exportList(db, admin, { type: "lead", format, columns: LEAD_COLUMNS });
      expect(file.rows).toBe(200);
      expect(file.fileName.endsWith(`.${format}`)).toBe(true);
      const again = await check(file.fileName, file.bytes);
      expect(again.counts, format).toEqual({ new: 0, update: 0, skip: 200, error: 0 });
    }

    // The export follows the view: a search narrows it.
    const one = await exportList(db, admin, {
      type: "lead",
      format: "csv",
      q: "margie.mitchell",
      columns: ["name", "email"],
    });
    // A UTF-8 byte order mark first (TextDecoder takes it off), so Excel reads it as UTF-8.
    expect([...one.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(one.bytes).split("\r\n")).toEqual([
      "First name,Last name,Email",
      "Margie,Mitchell,margie.mitchell.0@glaring-issue.pk",
    ]);
  });

  test("a cell starting with = is neutralized", async ({ db }) => {
    const { admin } = await setUp(db);
    await createLead(db, admin, {
      firstName: '=HYPERLINK("http://evil.example","Click")',
      lastName: "@SUM(A1)",
      companyName: "-2+3",
      phone: "+92 300 1234567",
    });
    const csv = await exportList(db, admin, {
      type: "lead",
      format: "csv",
      columns: ["name", "company", "phone"],
    });
    const lines = new TextDecoder().decode(csv.bytes).split("\r\n");
    expect(lines[1]).toBe(
      `"'=HYPERLINK(""http://evil.example"",""Click"")",'@SUM(A1),'-2+3,'+923001234567`,
    );

    // In a workbook every value is a text cell, never a formula.
    const xlsx = await exportList(db, admin, {
      type: "lead",
      format: "xlsx",
      columns: ["name", "company"],
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(xlsx.bytes) as never);
    const cell = book.worksheets[0]?.getCell("A2");
    expect(cell?.type).toBe(ExcelJS.ValueType.String);
    expect(cell?.value).toBe('=HYPERLINK("http://evil.example","Click")');
    expect(cell?.formula).toBeUndefined();

    expect(neutralizeCell("plain")).toBe("plain");
    expect(neutralizeCell("\t=1")).toBe("'\t=1");
  });

  test("members can't export; unknown columns are refused", async ({ db }) => {
    const { admin } = await setUp(db);
    const person = await createUser(db);
    await addMember(db, admin.workspaceId, person.id, "member");
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    await expect(
      exportList(db, member, { type: "lead", format: "csv", columns: ["name"] }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      exportList(db, admin, { type: "lead", format: "csv", columns: ["password"] }),
    ).rejects.toThrow('There\'s no column "password" to export.');
  });
});
