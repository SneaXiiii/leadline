import ExcelJS from "exceljs";
import Papa from "papaparse";
import { ValidationError } from "../errors.ts";
import { zipEntries } from "../files/zip.ts";

// Reads an uploaded lead sheet (.xlsx or .csv) into one shape: a header and rows of text cells.
// Blank rows are dropped, cells are trimmed, dates become ISO text, and a title or notes above
// the table are skipped by finding the header row. A two-row header made with merged cells
// ("Name" over "First" and "Last") becomes one header row ("Name First", "Name Last").

export interface SheetRow {
  /** Where the row is in the file: the sheet's row number, or the CSV record number. */
  row: number;
  /** One text cell per header; empty string when blank. */
  cells: string[];
}

export interface SheetTable {
  headers: string[];
  /** Row number of the (last) header row; 0 when there's no table. */
  headerRow: number;
  rows: SheetRow[];
}

export interface SheetTab {
  name: string;
  /** Rows with anything in them, header and notes included. */
  filledRows: number;
}

/** Only this far down is searched for the header row. */
const HEADER_SEARCH_ROWS = 20;
/** An .xlsx may unpack to at most this much (zip bomb guard). */
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;

const unreadable = (what: string) =>
  new ValidationError(`That ${what} couldn't be read. Save it again and retry.`);

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

const isZip = (bytes: Uint8Array) =>
  bytes.length > 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04;

// --- Shared ---------------------------------------------------------------------------------

/** Column letters for a header with no name: A, B, …, Z, AA. */
function columnLetters(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** Names every column: blanks become "Column C", repeats get " (2)", " (3)". */
function nameHeaders(raw: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((text, i) => {
    const base = clean(text) || `Column ${columnLetters(i)}`;
    const count = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), count);
    return count === 1 ? base : `${base} (${String(count)})`;
  });
}

/** Cuts trailing empty header columns that no row uses either. */
function trimColumns(headers: string[], rows: string[][]): number {
  let width = headers.length;
  while (width > 0 && !headers[width - 1] && rows.every((r) => !r[width - 1])) width -= 1;
  return width;
}

/** A row counts as a header if it has at least two different filled cells. */
const looksLikeHeader = (cells: string[]) => new Set(cells.filter(Boolean)).size >= 2;

function toTable(
  lines: { row: number; cells: string[] }[],
  headerAt: number,
  headerCells: string[],
): SheetTable {
  const body = lines.slice(headerAt + 1).filter((l) => l.cells.some(Boolean));
  const width = trimColumns(
    headerCells,
    body.map((l) => l.cells),
  );
  const headers = nameHeaders(headerCells.slice(0, width));
  return {
    headers,
    headerRow: lines[headerAt]?.row ?? 0,
    rows: body.map((l) => ({
      row: l.row,
      cells: headers.map((_, i) => l.cells[i] ?? ""),
    })),
  };
}

const EMPTY: SheetTable = { headers: [], headerRow: 0, rows: [] };

// --- CSV ------------------------------------------------------------------------------------

/** UTF-8 (a byte-order mark is dropped), falling back to Windows-1252 as older Excel writes. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** A CSV file as a table. The delimiter (comma, semicolon, tab) is detected. */
export function parseCsv(bytes: Uint8Array): SheetTable {
  const text = decodeText(bytes);
  if (text.includes("\u0000")) throw unreadable("CSV file");
  const lines: { row: number; cells: string[] }[] = [];
  let record = 0;
  // Papa Parse streams the text record by record; only trimmed cells are kept.
  Papa.parse<string[]>(text, {
    delimiter: "",
    skipEmptyLines: false,
    step: (result) => {
      record += 1;
      lines.push({ row: record, cells: result.data.map((cell) => clean(cell)) });
    },
  });
  const headerAt = lines.slice(0, HEADER_SEARCH_ROWS).findIndex((l) => looksLikeHeader(l.cells));
  if (headerAt < 0) return EMPTY;
  return toTable(lines, headerAt, lines[headerAt]?.cells ?? []);
}

// --- XLSX -----------------------------------------------------------------------------------

function isoDate(date: Date): string {
  const iso = date.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}

/** A cell's value as text: formulas give their result, rich text its plain text, dates ISO. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return isoDate(value);
  if (typeof value === "string") return clean(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if ("richText" in value) return clean(value.richText.map((part) => part.text).join(""));
  if ("hyperlink" in value) return clean(value.text);
  if ("formula" in value || "sharedFormula" in value) {
    return cellText((value as { result?: ExcelJS.CellValue }).result);
  }
  return ""; // error values such as #N/A
}

async function loadWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const entries = isZip(bytes) ? zipEntries(bytes) : null;
  if (!entries?.some((e) => e.name === "xl/workbook.xml")) throw unreadable("Excel file");
  const unpacked = entries.reduce((sum, e) => sum + e.uncompressedSize, 0);
  if (unpacked > MAX_UNPACKED_BYTES) {
    throw new ValidationError("That Excel file is too big to import. Split it into smaller files.");
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as never,
    );
  } catch {
    throw unreadable("Excel file");
  }
  return workbook;
}

interface XlsxLine {
  row: number;
  cells: string[];
  /** Per column, the address of the merged block the cell belongs to (its own if none). */
  masters: string[];
}

function readLines(sheet: ExcelJS.Worksheet): XlsxLine[] {
  const width = sheet.columnCount;
  const lines: XlsxLine[] = [];
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    const masters: string[] = [];
    for (let c = 1; c <= width; c += 1) {
      const cell = row.getCell(c);
      const master = cell.isMerged ? cell.master : cell;
      // A block merged across columns shows its value once; the other cells of the block would
      // repeat it, and a title would look like a row of headers.
      cells.push(masters.includes(master.address) ? "" : cellText(master.value));
      masters.push(master.address);
    }
    lines.push({ row: r, cells, masters });
  }
  return lines;
}

/**
 * The header row. When a header cell is merged across columns ("Name" over A:B), the row under
 * it names the columns in the block ("First", "Last"), and the header is both rows together.
 */
function xlsxHeader(lines: XlsxLine[]): { at: number; cells: string[] } | null {
  const at = lines.slice(0, HEADER_SEARCH_ROWS).findIndex((l) => looksLikeHeader(l.cells));
  const top = lines[at];
  if (at < 0 || !top) return null;
  const inBlock = (i: number) => top.masters.filter((m) => m === top.masters[i]).length > 1;
  const below = lines[at + 1];
  if (!below || !top.cells.some((_, i) => inBlock(i))) return { at, cells: top.cells };
  const labels = new Map(
    top.masters.map((m, i) => [m, top.cells[i] ?? ""] as const).filter(([, t]) => t),
  );
  const cells = top.masters.map((master, i) => {
    const label = labels.get(master) ?? "";
    // A cell merged down from the top row has no sub-header of its own.
    const sub = below.masters[i] === master ? "" : (below.cells[i] ?? "");
    return inBlock(i) ? clean(`${label} ${sub}`) : label || sub;
  });
  return { at: at + 1, cells };
}

/** The tabs of a workbook, in order, with how many rows have anything in them. */
export async function listTabs(bytes: Uint8Array): Promise<SheetTab[]> {
  const workbook = await loadWorkbook(bytes);
  return workbook.worksheets.map((sheet) => {
    let filledRows = 0;
    sheet.eachRow(() => {
      filledRows += 1;
    });
    return { name: sheet.name, filledRows };
  });
}

/** One tab of an .xlsx as a table; the first tab when none is named. */
export async function parseXlsx(bytes: Uint8Array, tab?: string): Promise<SheetTable> {
  const workbook = await loadWorkbook(bytes);
  const sheet = tab === undefined ? workbook.worksheets[0] : workbook.getWorksheet(tab);
  if (!sheet) throw new ValidationError(`There's no tab called "${tab ?? ""}" in that file.`);
  const lines = readLines(sheet);
  const header = xlsxHeader(lines);
  if (!header) return EMPTY;
  return toTable(lines, header.at, header.cells);
}

/** An uploaded sheet as a table, by its content: .xlsx (a zip) or CSV text. */
export async function parseSheet(
  bytes: Uint8Array,
  options: { tab?: string } = {},
): Promise<SheetTable> {
  return isZip(bytes) ? parseXlsx(bytes, options.tab) : parseCsv(bytes);
}
