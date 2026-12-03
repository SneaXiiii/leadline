import { Readable } from "node:stream";
import { beforeAll, describe, expect, it } from "vitest";
import {
  BIG_CSV,
  BIG_CSV_ROWS,
  bigCsv,
  csvFixtures,
  fixtureManifest,
  xlsxFixtures,
  type FixtureInfo,
  type FixtureName,
} from "@/test/fixture-files";
import {
  cleanHeaders,
  columnLetter,
  fileKind,
  findHeaderRow,
  openCsv,
  openFile,
  openRows,
  parseCsv,
  parseXlsx,
  type ParsedSheet,
} from "./parse";

let csv: Record<string, string>;
let xlsx: Record<string, Buffer>;

beforeAll(async () => {
  csv = csvFixtures();
  xlsx = await xlsxFixtures();
});

function parseFixture(name: string): Promise<ParsedSheet> {
  if (name === BIG_CSV) return parseCsv(bigCsv());
  return name.endsWith(".xlsx") ? parseXlsx(xlsx[name]) : parseCsv(csv[name]);
}

const column = (sheet: ParsedSheet, header: string) => {
  const index = sheet.headers.indexOf(header);
  expect(index, `column ${header}`).toBeGreaterThanOrEqual(0);
  return sheet.rows.map((row) => row.values[index]);
};

describe("every fixture parses to the expected rows", () => {
  const fixtures = Object.entries(fixtureManifest) as [FixtureName, FixtureInfo][];

  it.each(fixtures)("%s", async (name, info) => {
    const sheet = await parseFixture(name);
    expect(sheet.headerRow).toBe(info.headerRow);
    expect(sheet.rows).toHaveLength(info.dataRows);
    expect(sheet.tab).toBe(info.tab ?? null);
    // Every row is as wide as the header, and no row is blank.
    for (const row of sheet.rows) {
      expect(row.values).toHaveLength(sheet.headers.length);
      expect(row.values.some((value) => value !== "")).toBe(true);
      expect(row.rowNumber).toBeGreaterThan(sheet.headerRow);
    }
  });
});

describe("CSV", () => {
  it("reads a tidy file", async () => {
    const sheet = await parseCsv(csv["clean.csv"]);
    expect(sheet.headers).toEqual(["Name", "Company", "Phone", "Email", "Status", "City"]);
    expect(sheet.rows[0]).toEqual({
      rowNumber: 2,
      values: [
        "Sara Khan",
        "Indus Textiles",
        "+923001234567",
        "sara.khan@example.com",
        "New",
        "Lahore",
      ],
    });
    expect(sheet.tabs).toEqual([]);
  });

  it("skips the title line, blank rows and rows of only commas, and keeps row numbers", async () => {
    const sheet = await parseCsv(csv["blank-rows.csv"]);
    expect(sheet.headers).toEqual(["Name", "Phone", "Email", "Status"]);
    expect(column(sheet, "Name")).toEqual([
      "Sara Khan",
      "Ahmed Hussain",
      "Fatima Iqbal",
      "Usman Butt",
      "Emma Smith",
      "Olivia Taylor",
    ]);
    expect(sheet.rows.map((row) => row.rowNumber)).toEqual([4, 6, 7, 10, 11, 12]);
    // A missing value stays an empty cell in the right column.
    expect(column(sheet, "Email")[2]).toBe("");
    expect(column(sheet, "Phone")[3]).toBe("");
  });

  it("reads Urdu text and drops the byte-order mark", async () => {
    const sheet = await parseCsv(Buffer.from(csv["urdu.csv"], "utf8"));
    expect(sheet.headers).toEqual(["Name", "Phone", "شہر", "Notes"]);
    expect(column(sheet, "شہر")).toEqual(["لاہور", "کراچی", "اسلام آباد", "ملتان", "فیصل آباد"]);
    expect(sheet.rows[4].values[0]).toBe("Bilal احمد");
  });

  it("keeps commas, quotes and line breaks that are inside quoted fields", async () => {
    const sheet = await parseCsv(csv["quoted-fields.csv"]);
    expect(column(sheet, "Name")[0]).toBe("Khan, Sara");
    expect(column(sheet, "Company").slice(0, 2)).toEqual([
      "Indus Textiles, Ltd.",
      'Crescent "Star" Traders',
    ]);
    expect(column(sheet, "Notes")).toEqual([
      'Said: "call me Monday"',
      "Line one\r\nLine two",
      "Wants pricing, a demo, and references",
      "",
    ]);
  });

  it("gives the same rows when the file arrives in small pieces", async () => {
    const whole = await parseCsv(csv["urdu.csv"]);
    const bytes = Buffer.from(csv["urdu.csv"], "utf8");
    // 7 bytes at a time cuts through multi-byte Urdu letters and through quoted fields.
    const pieces: Buffer[] = [];
    for (let i = 0; i < bytes.length; i += 7) pieces.push(bytes.subarray(i, i + 7));
    const streamed = await parseCsv(Readable.from(pieces));
    expect(streamed.headers).toEqual(whole.headers);
    expect(streamed.rows).toEqual(whole.rows);
  });

  it("streams the 50k file row by row without holding it all", async () => {
    const text = bigCsv();
    const pieces: string[] = [];
    for (let i = 0; i < text.length; i += 64 * 1024) pieces.push(text.slice(i, i + 64 * 1024));

    const sheet = await openCsv(Readable.from(pieces));
    expect(sheet.headers).toEqual([
      "Name",
      "Company",
      "Phone",
      "Email",
      "Status",
      "City",
      "Budget",
    ]);
    let count = 0;
    let last: string[] = [];
    for await (const row of sheet.rows) {
      count++;
      last = row.values;
    }
    expect(count).toBe(BIG_CSV_ROWS);
    expect(last[0]).toMatch(/ 50000$/);
  });

  it("reads semicolon and tab separated files", async () => {
    const semicolons = await parseCsv(
      "Name;Phone\nSara Khan;0300 1234567\nEmma Smith;212 736 5000\n",
    );
    expect(semicolons.headers).toEqual(["Name", "Phone"]);
    expect(semicolons.rows[1].values).toEqual(["Emma Smith", "212 736 5000"]);
    const tabs = await parseCsv("Name\tPhone\nSara Khan\t0300 1234567\n");
    expect(tabs.rows[0].values).toEqual(["Sara Khan", "0300 1234567"]);
  });

  it("can stop early without reading the rest", async () => {
    const sheet = await openCsv(bigCsv(2000));
    const first: string[] = [];
    for await (const row of sheet.rows) {
      first.push(row.values[0]);
      if (first.length === 3) break;
    }
    expect(first).toHaveLength(3);
  });

  it("uses a header row the user picked instead of the detected one", async () => {
    const sheet = await parseCsv("a,b\nName,Phone\nSara,0300\n", { headerRow: 2 });
    expect(sheet.headers).toEqual(["Name", "Phone"]);
    expect(sheet.rows).toEqual([{ rowNumber: 3, values: ["Sara", "0300"] }]);
    await expect(parseCsv("Name,Phone\n\nSara,1\n", { headerRow: 2 })).rejects.toThrow(
      "Row 2 is empty",
    );
  });

  it("refuses an empty file with a message for the user", async () => {
    await expect(parseCsv("")).rejects.toThrow("This sheet is empty.");
    await expect(parseCsv("\n\n,,,\n")).rejects.toThrow("This sheet is empty.");
  });
});

describe("XLSX", () => {
  it("turns dates, numbers, formulas and true/false cells into text", async () => {
    const sheet = await parseXlsx(xlsx["dates-and-types.xlsx"]);
    expect(sheet.headers).toEqual([
      "Name",
      "Phone",
      "Signed up",
      "Budget",
      "Budget with tax",
      "Newsletter",
    ]);
    expect(sheet.rows[0].values).toEqual([
      "Sara Khan",
      "3001234567",
      "2026-10-01",
      "1000",
      "1170",
      "TRUE",
    ]);
    expect(column(sheet, "Signed up")[4]).toBe("2026-10-05");
    expect(column(sheet, "Newsletter")).toEqual(["TRUE", "FALSE", "TRUE", "FALSE", "TRUE"]);
  });

  it("skips a merged title and fills a company merged down over its leads", async () => {
    const sheet = await parseXlsx(xlsx["merged-cells.xlsx"]);
    expect(sheet.headers).toEqual(["Company", "Name", "Phone", "Status"]);
    expect(column(sheet, "Company")).toEqual([
      "Indus Textiles",
      "Indus Textiles",
      "Indus Textiles",
      "Summit Dental",
      "Summit Dental",
      "Atlas Motors",
    ]);
    expect(column(sheet, "Name")[1]).toBe("Ahmed Hussain");
  });

  it("picks the tab that holds the leads, and reads another tab when asked", async () => {
    const guessed = await parseXlsx(xlsx["multi-tab.xlsx"]);
    expect(guessed.tabs).toEqual(["Summary", "Leads", "Old leads"]);
    expect(guessed.tab).toBe("Leads");
    expect(guessed.headers).toEqual(["Name", "Company", "Phone", "City"]);

    const old = await parseXlsx(xlsx["multi-tab.xlsx"], { tab: "Old leads" });
    expect(old.headerRow).toBe(3);
    expect(old.headers).toEqual(["Name", "Phone"]);
    expect(old.rows).toHaveLength(3);

    await expect(parseXlsx(xlsx["multi-tab.xlsx"], { tab: "Nope" })).rejects.toThrow(
      'There is no tab called "Nope".',
    );
  });

  it("refuses a file that isn't a workbook", async () => {
    await expect(parseXlsx(Buffer.from("Name,Phone\nSara,1\n"))).rejects.toThrow(
      "isn't a readable Excel workbook",
    );
  });
});

describe("helpers", () => {
  it("finds the header under a title line", () => {
    expect(
      findHeaderRow([
        ["Title", "", ""],
        ["", "", ""],
        ["Name", "Phone", "Email"],
      ]),
    ).toBe(2);
    expect(findHeaderRow([["Phone"], ["0300"]])).toBe(0);
    expect(findHeaderRow([[""], ["", ""]])).toBe(-1);
  });

  it("names blank and repeated headers", () => {
    expect(cleanHeaders(["Name", "", "Phone", "phone", " Notes  here "], 6)).toEqual([
      "Name",
      "Column B",
      "Phone",
      "phone (2)",
      "Notes here",
      "Column F",
    ]);
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual([
      "A",
      "Z",
      "AA",
      "AB",
      "ZZ",
      "AAA",
    ]);
  });

  it("keeps a column that has values but no header", async () => {
    const sheet = await parseCsv("Name,Phone\nSara,0300,extra\n");
    expect(sheet.headers).toEqual(["Name", "Phone", "Column C"]);
    expect(sheet.rows[0].values).toEqual(["Sara", "0300", "extra"]);
  });

  it("knows which files it can read", () => {
    expect(fileKind("Leads.XLSX")).toBe("xlsx");
    expect(fileKind("leads.csv")).toBe("csv");
    expect(fileKind("leads.tsv")).toBe("csv");
    expect(fileKind("leads.xls")).toBeNull();
    expect(fileKind("leads.pdf")).toBeNull();
  });

  it("opens either kind of file, and rows read from a live sheet", async () => {
    const fromCsv = await openFile("csv", csv["clean.csv"]);
    expect(fromCsv.headers).toHaveLength(6);
    const fromXlsx = await openFile("xlsx", Readable.from([xlsx["multi-tab.xlsx"]]));
    expect(fromXlsx.tab).toBe("Leads");

    const live = await openRows(
      [
        ["Name", "Phone"],
        ["Sara", "0300"],
        ["", ""],
        ["Emma", "212"],
      ],
      {},
      { tabs: ["Leads"], tab: "Leads" },
    );
    const rows = [];
    for await (const row of live.rows) rows.push(row);
    expect(rows).toEqual([
      { rowNumber: 2, values: ["Sara", "0300"] },
      { rowNumber: 4, values: ["Emma", "212"] },
    ]);
  });
});
