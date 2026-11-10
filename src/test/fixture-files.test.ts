import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  BIG_CSV,
  bigCsv,
  csvFixtures,
  FIXTURES_DIR,
  fixtureManifest,
  fixturesReadme,
  xlsxFixtures,
  type FixtureInfo,
} from "./fixture-files";

const committed = Object.keys(fixtureManifest).filter((name) => name !== BIG_CSV);
const manifest: Record<string, FixtureInfo> = fixtureManifest;

/** Rows that have at least one non-empty cell. */
function filledRows(sheet: ExcelJS.Worksheet): number[] {
  const rows: number[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    if (row.cellCount > 0) rows.push(number);
  });
  return rows;
}

describe("fixture files", () => {
  it("are all in the repo and listed in the README", () => {
    for (const name of committed) {
      expect(existsSync(join(FIXTURES_DIR, name)), name).toBe(true);
    }
    expect(readFileSync(join(FIXTURES_DIR, "README.md"), "utf8")).toBe(fixturesReadme());
  });

  it("CSV files match what the generator writes, byte for byte", () => {
    for (const [name, text] of Object.entries(csvFixtures())) {
      expect(readFileSync(join(FIXTURES_DIR, name), "utf8"), name).toBe(text);
    }
  });

  it("the Urdu file starts with a BOM and the quoted file uses Windows line endings", () => {
    expect(readFileSync(join(FIXTURES_DIR, "urdu.csv"))[0]).toBe(0xef);
    expect(readFileSync(join(FIXTURES_DIR, "quoted-fields.csv"), "utf8")).toContain("\r\n");
  });

  it("workbooks open and hold the rows the manifest promises", async () => {
    for (const name of Object.keys(await xlsxFixtures())) {
      const info = manifest[name];
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(join(FIXTURES_DIR, name));
      const sheet = workbook.getWorksheet(info.tab!);
      expect(sheet, `${name} has a ${info.tab} tab`).toBeDefined();
      const dataRows = filledRows(sheet!).filter((row) => row > info.headerRow);
      expect(dataRows.length, name).toBe(info.dataRows);
    }
  });

  it("the workbooks really have the problems they claim", async () => {
    const open = async (name: string) => {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(join(FIXTURES_DIR, name));
      return workbook;
    };

    const typed = (await open("dates-and-types.xlsx")).getWorksheet("Leads")!;
    expect(typed.getCell("B2").value).toBe(3001234567);
    expect(typed.getCell("C2").value).toBeInstanceOf(Date);
    expect(typed.getCell("E2").value).toMatchObject({ formula: "D2*1.17" });
    expect(typed.getCell("F2").value).toBe(true);

    const merged = (await open("merged-cells.xlsx")).getWorksheet("Leads")!;
    expect(merged.getCell("A1").isMerged).toBe(true);
    expect(merged.getCell("A5").isMerged).toBe(true);
    expect(merged.getCell("A5").master.address).toBe("A4");

    const tabs = await open("multi-tab.xlsx");
    expect(tabs.worksheets.map((sheet) => sheet.name)).toEqual(["Summary", "Leads", "Old leads"]);
  });

  it("the big CSV is repeatable and has the promised rows", () => {
    const small = bigCsv(200);
    expect(bigCsv(200)).toBe(small);
    expect(small.trimEnd().split("\n")).toHaveLength(201);
  });
});
