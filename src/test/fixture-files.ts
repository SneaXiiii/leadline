import ExcelJS from "exceljs";
import { Random } from "@/lib/random";

/**
 * The sample spreadsheets in `fixtures/`, each with a known problem. They are written by
 * `npm run fixtures` from this file, so the files and what a test should expect from them
 * can't drift apart. Add a new awkward case here, never by editing a file by hand.
 */
export interface FixtureInfo {
  /** What is awkward about this file. */
  problem: string;
  /** For workbooks: the tab that holds the leads. */
  tab?: string;
  /** 1-based row number of the header row. */
  headerRow: number;
  /** How many lead rows a correct import finds (blank rows don't count). */
  dataRows: number;
}

export const FIXTURES_DIR = "fixtures";
export const BIG_CSV = "big-50k.csv";
export const BIG_CSV_ROWS = 50_000;

export const fixtureManifest = {
  "clean.csv": {
    problem: "Nothing. A tidy sheet, as the baseline.",
    headerRow: 1,
    dataRows: 25,
  },
  "messy-phones.csv": {
    problem:
      "Phones in local and international formats from several countries, some impossible to " +
      "resolve. The Expected column holds the E.164 result, or FLAG when it must go to review.",
    headerRow: 1,
    dataRows: 20,
  },
  "duplicates.csv": {
    problem:
      "The same person more than once: 3 repeated phones (written differently) and 2 repeated " +
      "emails (different letter case). 12 rows, 7 distinct people.",
    headerRow: 1,
    dataRows: 12,
  },
  "blank-rows.csv": {
    problem:
      "A title line and a blank line above the header, blank rows between leads, a row of " +
      "only commas, and blank lines at the end.",
    headerRow: 3,
    dataRows: 6,
  },
  "urdu.csv": {
    problem: "Urdu (right-to-left) text in values and one header, saved as UTF-8 with a BOM.",
    headerRow: 1,
    dataRows: 5,
  },
  "quoted-fields.csv": {
    problem:
      "Fields with commas, double quotes and line breaks inside them, and Windows line endings.",
    headerRow: 1,
    dataRows: 4,
  },
  "dates-and-types.xlsx": {
    problem:
      "Real date cells, phones stored as numbers (so the leading zero is gone), a formula " +
      "cell and a true/false cell.",
    tab: "Leads",
    headerRow: 1,
    dataRows: 5,
  },
  "merged-cells.xlsx": {
    problem:
      "A merged title across the top, and a Company cell merged down over the leads that share it.",
    tab: "Leads",
    headerRow: 3,
    dataRows: 6,
  },
  "multi-tab.xlsx": {
    problem:
      "Three tabs: Summary (not leads), Leads (8 leads, header on row 1) and Old leads " +
      "(3 leads, header on row 3).",
    tab: "Leads",
    headerRow: 1,
    dataRows: 8,
  },
  [BIG_CSV]: {
    problem: "50,000 rows, to prove imports don't time out. Not committed; built on demand.",
    headerRow: 1,
    dataRows: BIG_CSV_ROWS,
  },
} satisfies Record<string, FixtureInfo>;

export type FixtureName = keyof typeof fixtureManifest;

type Cell = string | number;

function toCsv(rows: Cell[][], lineEnding = "\n"): string {
  const escape = (cell: Cell) => {
    const text = String(cell);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => row.map(escape).join(",")).join(lineEnding) + lineEnding;
}

const PEOPLE: [name: string, company: string, phone: string, city: string][] = [
  ["Sara Khan", "Indus Textiles", "+923001234567", "Lahore"],
  ["Ahmed Hussain", "Crescent Traders", "+923214567890", "Karachi"],
  ["Fatima Iqbal", "Bright Path Academy", "+923335551234", "Islamabad"],
  ["Usman Butt", "Northwind Logistics", "+923459876543", "Faisalabad"],
  ["Zainab Chaudhry", "Blue Harbor Realty", "+923121112233", "Multan"],
  ["Emma Smith", "Summit Dental", "+12127365000", "New York"],
  ["James Johnson", "Kite Digital", "+16175423000", "Boston"],
  ["Olivia Taylor", "Atlas Motors", "+447911123456", "London"],
  ["Noah Walker", "Green Leaf Foods", "+447700900123", "Manchester"],
  ["Layla Al Mansoori", "Pearl Travel", "+971501234567", "Dubai"],
];
const STATUSES = ["New", "Contacted", "Interested", "Not interested", "Won", "Lost"];
const emailOf = (name: string, n: number | "" = "") =>
  `${name.toLowerCase().replaceAll(" ", ".")}${n}@example.com`;

/** Every committed CSV fixture, as file name -> file text. */
export function csvFixtures(): Record<string, string> {
  const header = ["Name", "Company", "Phone", "Email", "Status", "City"];

  const clean: Cell[][] = [header];
  for (let i = 0; i < 25; i++) {
    const [name, company, phone, city] = PEOPLE[i % PEOPLE.length];
    // Later rounds reuse the names with a different last digit, so every phone is distinct.
    const round = Math.floor(i / PEOPLE.length);
    clean.push([
      round === 0 ? name : `${name} ${["Jr", "II"][round - 1]}`,
      company,
      phone.slice(0, -1) + ((Number(phone.at(-1)) + round) % 10),
      emailOf(name, round === 0 ? "" : round),
      STATUSES[i % STATUSES.length],
      city,
    ]);
  }

  const messyPhones: Cell[][] = [
    ["Name", "Phone", "Country", "Expected"],
    // Pakistan, the workspace default in tests: the Country column is left blank.
    ["Local with spaces", "0300 1234567", "", "+923001234567"],
    ["Local with dashes", "0300-123-4567", "", "+923001234567"],
    ["International with plus", "+92 300 1234567", "", "+923001234567"],
    ["International with 00", "0092 300 1234567", "", "+923001234567"],
    ["Country code, no plus", "923001234567", "", "+923001234567"],
    ["Brackets and dots", "(0321) 456.7890", "", "+923214567890"],
    ["Spaces around", "  03335551234  ", "", "+923335551234"],
    // Other countries: the Country column overrides the default.
    ["US local", "(212) 736-5000", "US", "+12127365000"],
    ["US with 1", "1-617-542-3000", "US", "+16175423000"],
    ["UK local", "07911 123456", "GB", "+447911123456"],
    ["UK international", "+44 7911 123456", "GB", "+447911123456"],
    ["UAE local", "050 123 4567", "AE", "+971501234567"],
    ["UAE with 00", "00971 50 123 4567", "AE", "+971501234567"],
    // A plus sign settles the country even when the Country column disagrees.
    ["Plus beats country column", "+44 7911 123456", "US", "+447911123456"],
    // These can't be resolved and must be flagged for review, never guessed.
    ["Too short", "0300 12345", "", "FLAG"],
    ["Too long", "0300 1234567890123", "", "FLAG"],
    ["Two numbers in one cell", "03001234567 / 03211234567", "", "FLAG"],
    ["Words", "call after 5pm", "", "FLAG"],
    ["US without area code", "736-5000", "US", "FLAG"],
    ["Just digits, no country fits", "12345", "", "FLAG"],
  ];

  const duplicates: Cell[][] = [
    ["Name", "Phone", "Email"],
    ["Sara Khan", "+923001234567", "sara.khan@example.com"],
    ["Ahmed Hussain", "+923214567890", "ahmed.hussain@example.com"],
    ["Fatima Iqbal", "+923335551234", "fatima.iqbal@example.com"],
    ["Usman Butt", "+923459876543", "usman.butt@example.com"],
    ["Emma Smith", "+12127365000", "emma.smith@example.com"],
    ["Olivia Taylor", "+447911123456", "olivia.taylor@example.com"],
    ["Layla Al Mansoori", "+971501234567", "layla@example.com"],
    // Same phones as rows above, written differently.
    ["Sara K.", "0300 1234567", ""],
    ["A. Hussain", "0321-4567890", "ahmed.h@example.com"],
    ["Emma S", "(212) 736-5000", ""],
    // Same emails as rows above, in a different letter case.
    ["Fatima I.", "", "Fatima.Iqbal@Example.com"],
    ["Olivia T", "", "OLIVIA.TAYLOR@EXAMPLE.COM"],
  ];

  const blankRows: Cell[][] = [
    ["Leads export - October", "", "", ""],
    ["", "", "", ""],
    ["Name", "Phone", "Email", "Status"],
    ["Sara Khan", "+923001234567", "sara.khan@example.com", "New"],
    ["", "", "", ""],
    ["Ahmed Hussain", "+923214567890", "ahmed.hussain@example.com", "Contacted"],
    ["Fatima Iqbal", "+923335551234", "", "New"],
    ["", "", "", ""],
    ["", "", "", ""],
    ["Usman Butt", "", "usman.butt@example.com", "Won"],
    ["Emma Smith", "+12127365000", "emma.smith@example.com", "Lost"],
    ["Olivia Taylor", "+447911123456", "olivia.taylor@example.com", "New"],
  ];

  const urdu: Cell[][] = [
    ["Name", "Phone", "شہر", "Notes"],
    ["احمد خان", "+923001234567", "لاہور", "کل دوبارہ کال کریں"],
    ["فاطمہ علی", "+923214567890", "کراچی", ""],
    ["محمد عثمان", "+923335551234", "اسلام آباد", "قیمت کی فہرست بھیجیں"],
    ["عائشہ ملک", "+923459876543", "ملتان", ""],
    ["Bilal احمد", "+923121112233", "فیصل آباد", "Mixed English اور اردو"],
  ];

  const quoted: Cell[][] = [
    ["Name", "Company", "Phone", "Notes"],
    ["Khan, Sara", "Indus Textiles, Ltd.", "+923001234567", 'Said: "call me Monday"'],
    ["Ahmed Hussain", 'Crescent "Star" Traders', "+923214567890", "Line one\r\nLine two"],
    ["Emma Smith", "Summit Dental", "+12127365000", "Wants pricing, a demo, and references"],
    ["Olivia Taylor", "Atlas Motors", "+447911123456", ""],
  ];

  return {
    "clean.csv": toCsv(clean),
    "messy-phones.csv": toCsv(messyPhones),
    "duplicates.csv": toCsv(duplicates),
    // The blank lines at the end are part of the problem.
    "blank-rows.csv": toCsv(blankRows) + "\n\n",
    "urdu.csv": "﻿" + toCsv(urdu),
    "quoted-fields.csv": toCsv(quoted, "\r\n"),
  };
}

/** The large CSV, built on demand. The same rows every time. */
export function bigCsv(rows = BIG_CSV_ROWS): string {
  const r = new Random(50_000);
  const lines: Cell[][] = [["Name", "Company", "Phone", "Email", "Status", "City", "Budget"]];
  for (let i = 0; i < rows; i++) {
    const [name, company, , city] = PEOPLE[r.int(0, PEOPLE.length - 1)];
    lines.push([
      `${name} ${i + 1}`,
      company,
      `+923${r.digits(2, "0123")}${r.digits(7)}`,
      emailOf(name, i + 1),
      r.pick(STATUSES),
      city,
      r.int(1, 40) * 500,
    ]);
  }
  return toCsv(lines);
}

/** Every committed workbook fixture, as file name -> file bytes. */
export async function xlsxFixtures(): Promise<Record<string, Buffer>> {
  const workbook = () => {
    const wb = new ExcelJS.Workbook();
    wb.created = wb.modified = new Date("2026-11-02T09:00:00Z");
    return wb;
  };
  const bytes = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());

  const typed = workbook();
  const typedSheet = typed.addWorksheet("Leads");
  typedSheet.addRow(["Name", "Phone", "Signed up", "Budget", "Budget with tax", "Newsletter"]);
  PEOPLE.slice(0, 5).forEach(([name], i) => {
    const row = i + 2;
    typedSheet.addRow([
      name,
      // What Excel does to 0300 1234567 typed into a number cell.
      3001234567 + i,
      new Date(Date.UTC(2026, 9, 1 + i)),
      (i + 1) * 1000,
      { formula: `D${row}*1.17`, result: (i + 1) * 1170 },
      i % 2 === 0,
    ]);
  });
  typedSheet.getColumn(3).numFmt = "dd/mm/yyyy";

  const merged = workbook();
  const mergedSheet = merged.addWorksheet("Leads");
  mergedSheet.addRow(["Acme Sales - lead list"]);
  mergedSheet.mergeCells("A1:D1");
  mergedSheet.addRow([]);
  mergedSheet.addRow(["Company", "Name", "Phone", "Status"]);
  const byCompany: [string, string[]][] = [
    ["Indus Textiles", ["Sara Khan", "Ahmed Hussain", "Fatima Iqbal"]],
    ["Summit Dental", ["Emma Smith", "James Johnson"]],
    ["Atlas Motors", ["Olivia Taylor"]],
  ];
  let rowNumber = 4;
  for (const [company, names] of byCompany) {
    const firstRow = rowNumber;
    for (const name of names) {
      const phone = PEOPLE.find((person) => person[0] === name)![2];
      mergedSheet.addRow([company, name, phone, "New"]);
      rowNumber++;
    }
    // Only the top cell of a merged block keeps the value; importers must fill it down.
    if (names.length > 1) mergedSheet.mergeCells(`A${firstRow}:A${rowNumber - 1}`);
  }

  const tabs = workbook();
  const summary = tabs.addWorksheet("Summary");
  summary.addRow(["Report", "Value"]);
  summary.addRow(["Total leads", 11]);
  summary.addRow(["Exported by", "Bilal Ahmed"]);
  const current = tabs.addWorksheet("Leads");
  current.addRow(["Name", "Company", "Phone", "City"]);
  for (const [name, company, phone, city] of PEOPLE.slice(0, 8)) {
    current.addRow([name, company, phone, city]);
  }
  const old = tabs.addWorksheet("Old leads");
  old.addRow(["Archived 2025"]);
  old.addRow([]);
  old.addRow(["Name", "Phone"]);
  for (const [name, , phone] of PEOPLE.slice(7, 10)) old.addRow([name, phone]);

  return {
    "dates-and-types.xlsx": await bytes(typed),
    "merged-cells.xlsx": await bytes(merged),
    "multi-tab.xlsx": await bytes(tabs),
  };
}

/** The README that sits next to the fixture files. */
export function fixturesReadme(): string {
  const rows = Object.entries(fixtureManifest).map(
    ([name, info]: [string, FixtureInfo]) =>
      `| \`${name}\` | ${info.problem} | ${info.tab ?? ""} | ${info.headerRow} | ${info.dataRows} |`,
  );
  return [
    "# Fixture files",
    "",
    "Sample spreadsheets with known problems, for import and parser tests. All data is made up.",
    "",
    "Don't edit these by hand. They are written by `npm run fixtures` from",
    "`src/test/fixture-files.ts`, which also holds what tests should expect from each file.",
    `\`${BIG_CSV}\` is not committed; \`npm run fixtures -- --big\` builds it.`,
    "",
    "| File | What's awkward about it | Leads tab | Header row | Lead rows |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}
