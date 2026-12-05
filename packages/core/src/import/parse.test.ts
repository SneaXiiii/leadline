import { makeZip, readFixture } from "@leadline/testing";
import { describe, expect, test } from "vitest";
import { ValidationError } from "../errors.ts";
import { listTabs, parseCsv, parseSheet, parseXlsx } from "./parse.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const LEAD_HEADERS = [
  "First name",
  "Last name",
  "Company",
  "Email",
  "Phone",
  "City",
  "Source",
  "Created",
];

describe("parsers (task 4.2): each fixture parses to its documented row count", () => {
  test("clean-leads.csv: 200 rows", async () => {
    const table = await parseSheet(readFixture("clean-leads.csv"));
    expect(table.headers).toEqual(LEAD_HEADERS);
    expect(table.headerRow).toBe(1);
    expect(table.rows).toHaveLength(200);
    expect(table.rows[0]?.cells[4]).toMatch(/^\+923\d{9}$/);
  });

  test("messy-leads.csv: 120 rows; BOM, CRLF, blank lines, quotes and padding handled", async () => {
    const table = await parseSheet(readFixture("messy-leads.csv"));
    expect(table.headers).toEqual([
      "First Name",
      "LAST NAME",
      "Company",
      "E-mail",
      "Mobile #",
      "City",
      "Date added",
      "Notes",
    ]);
    expect(table.rows).toHaveLength(120);
    const [first] = table.rows;
    expect(first?.cells[0]).toBe(first?.cells[0]?.trim());
    expect(first?.cells[7]).toBe('Asked about pricing, "urgent", call after 4pm');
    expect(table.rows.every((r) => r.cells.length === 8)).toBe(true);
  });

  test("messy-leads.xlsx: 120 rows under a title and a two-row merged header", async () => {
    const table = await parseSheet(readFixture("messy-leads.xlsx"));
    expect(table.headers).toEqual([
      "Name First",
      "Name Last",
      "Contact Email",
      "Contact Phone",
      "Company",
      "City",
      "Date added",
      "Notes",
    ]);
    expect(table.headerRow).toBe(4);
    expect(table.rows).toHaveLength(120);
    expect(table.rows[0]?.row).toBe(5);
    // Real date cells come out as ISO dates; phones stored as numbers as their digits.
    expect(table.rows[0]?.cells[6]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(table.rows[4]?.cells[3]).toMatch(/^3\d{9}$/);
  });

  test("leads-50k.csv: 50,000 rows", async () => {
    const table = await parseSheet(readFixture("leads-50k.csv"));
    expect(table.headers).toEqual(LEAD_HEADERS);
    expect(table.rows).toHaveLength(50_000);
    expect(table.rows.at(-1)?.row).toBe(50_001);
  });

  test("multi-tab.xlsx: Leads 80, Contacts 60 under a title, no table on the others", async () => {
    const bytes = readFixture("multi-tab.xlsx");
    expect(await listTabs(bytes)).toEqual([
      { name: "Read me", filledRows: 2 },
      { name: "Leads", filledRows: 81 },
      { name: "Contacts", filledRows: 62 },
      { name: "Archive", filledRows: 0 },
    ]);
    const leads = await parseXlsx(bytes, "Leads");
    expect(leads.headers).toEqual(LEAD_HEADERS);
    expect(leads.rows).toHaveLength(80);
    const contacts = await parseSheet(bytes, { tab: "Contacts" });
    expect(contacts.headerRow).toBe(3);
    expect(contacts.headers).toEqual(["Full name", "Email", "Phone", "Company", "Job title"]);
    expect(contacts.rows).toHaveLength(60);
    expect(await parseXlsx(bytes, "Read me")).toEqual({ headers: [], headerRow: 0, rows: [] });
    expect(await parseXlsx(bytes, "Archive")).toEqual({ headers: [], headerRow: 0, rows: [] });
    // The first tab when none is chosen.
    expect((await parseXlsx(bytes)).rows).toHaveLength(0);
    await expect(parseXlsx(bytes, "Nope")).rejects.toThrow('There\'s no tab called "Nope"');
  });
});

describe("parsers: other files people send", () => {
  test("semicolon-separated, Windows-1252, unnamed and repeated columns", () => {
    const latin1 = Uint8Array.from([
      ...encode("Name;City;;City\r\nJos"),
      0xe9, // é in Windows-1252
      ...encode(";Lahore;x;Multan\r\n"),
    ]);
    const table = parseCsv(latin1);
    expect(table.headers).toEqual(["Name", "City", "Column C", "City (2)"]);
    expect(table.rows).toEqual([{ row: 2, cells: ["José", "Lahore", "x", "Multan"] }]);
  });

  test("a title line above the header, and short rows padded", () => {
    const table = parseCsv(encode("Leads from the expo\n\nName,Phone,Email\nAli,0300 1234567\n"));
    expect(table.headerRow).toBe(3);
    expect(table.rows).toEqual([{ row: 4, cells: ["Ali", "0300 1234567", ""] }]);
  });

  test("a file with no table gives no rows", () => {
    expect(parseCsv(encode("just one line\n"))).toEqual({ headers: [], headerRow: 0, rows: [] });
    expect(parseCsv(encode(""))).toEqual({ headers: [], headerRow: 0, rows: [] });
  });

  test("a zip that isn't a workbook, and a zip bomb, are refused", async () => {
    const notExcel = makeZip({ "word/document.xml": "<w:document/>" });
    await expect(parseSheet(notExcel)).rejects.toThrow(ValidationError);

    const bomb = makeZip({ "xl/workbook.xml": "<workbook/>" });
    const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    for (let i = 0; i + 4 <= bomb.length; i += 1) {
      if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 0xffffffff, true);
    }
    await expect(parseSheet(bomb)).rejects.toThrow("too big to import");
  });
});
