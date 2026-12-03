import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { UserError } from "@/lib/errors";

/**
 * Reads .csv and .xlsx files into rows of text. Both kinds come out in the same shape:
 * a header row, then the lead rows under it, with blank rows dropped.
 */
export interface ParsedRow {
  /** 1-based row number in the file, so a problem can be pointed at. */
  rowNumber: number;
  /** One trimmed string per header, in header order. Missing cells are "". */
  values: string[];
}

interface SheetInfo {
  /** Every tab in the workbook. Empty for CSV. */
  tabs: string[];
  /** The tab that was read. Null for CSV. */
  tab: string | null;
  /** 1-based row number of the header row. */
  headerRow: number;
  headers: string[];
}

/** A sheet whose rows are read on demand, so a big file never sits in memory whole. */
export interface SheetStream extends SheetInfo {
  rows: AsyncIterable<ParsedRow>;
}

/** A sheet read completely. */
export interface ParsedSheet extends SheetInfo {
  rows: ParsedRow[];
}

export interface ParseOptions {
  /** Workbook tab to read. Default: the tab that looks most like a list of leads. */
  tab?: string;
  /** 1-based header row. Default: found by looking at the first rows. */
  headerRow?: number;
}

export type FileKind = "csv" | "xlsx";
export type FileInput = string | Uint8Array | Readable;

interface RawRow {
  rowNumber: number;
  cells: string[];
}

/** How many rows are looked at to find the header row and the sheet's width. */
const LOOKAHEAD = 30;
const LEAD_WORDS = /name|phone|mobile|cell|tel|whatsapp|e-?mail|company|contact/i;

const isBlank = (cells: string[]) => cells.every((cell) => cell.trim() === "");
const filled = (cells: string[]) => cells.filter((cell) => cell.trim() !== "").length;

/**
 * The header row is the first row that is about as wide as the sheet. That skips a title
 * line or a note above the table, which fill one or two cells of a wider sheet.
 * Returns an index into `rows`, or -1 when every row is blank.
 */
export function findHeaderRow(rows: string[][]): number {
  const widest = Math.max(0, ...rows.map(filled));
  if (widest === 0) return -1;
  const needed = widest === 1 ? 1 : Math.max(2, Math.ceil(widest / 2));
  return rows.findIndex((cells) => filled(cells) >= needed);
}

/** Spreadsheet column letters: 0 -> A, 25 -> Z, 26 -> AA. */
export function columnLetter(index: number): string {
  let letters = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

/** Gives every column a usable, unique name: blanks become "Column C", repeats get " (2)". */
export function cleanHeaders(cells: string[], width: number): string[] {
  const seen = new Map<string, number>();
  return Array.from({ length: width }, (_, i) => {
    const name = (cells[i] ?? "").replace(/\s+/g, " ").trim() || `Column ${columnLetter(i)}`;
    const count = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), count);
    return count === 1 ? name : `${name} (${count})`;
  });
}

/** Finds the header in the first rows, then hands back the rows under it one at a time. */
async function openTable(
  source: AsyncIterator<RawRow>,
  options: ParseOptions,
  info: Pick<SheetInfo, "tabs" | "tab">,
): Promise<SheetStream> {
  const head: RawRow[] = [];
  const wanted = Math.max(LOOKAHEAD, (options.headerRow ?? 0) + LOOKAHEAD);
  while (head.length < wanted) {
    const next = await source.next();
    if (next.done) break;
    head.push(next.value);
  }

  let headerIndex: number;
  if (options.headerRow !== undefined) {
    headerIndex = head.findIndex((row) => row.rowNumber === options.headerRow);
    if (headerIndex < 0 || isBlank(head[headerIndex].cells)) {
      throw new UserError(`Row ${options.headerRow} is empty, so it can't be the header row.`);
    }
  } else {
    headerIndex = findHeaderRow(head.map((row) => row.cells));
    if (headerIndex < 0) throw new UserError("This sheet is empty.");
  }

  const header = head[headerIndex];
  const below = head.slice(headerIndex + 1);
  // Columns with values but no header still count, so nothing is silently dropped.
  const lastFilled = (cells: string[]) => cells.findLastIndex((cell) => cell.trim() !== "") + 1;
  const width = Math.max(lastFilled(header.cells), ...below.map((row) => lastFilled(row.cells)));
  const headers = cleanHeaders(header.cells, width);

  const toRow = ({ rowNumber, cells }: RawRow): ParsedRow => ({
    rowNumber,
    values: headers.map((_, i) => (cells[i] ?? "").trim()),
  });
  async function* rows(): AsyncGenerator<ParsedRow> {
    try {
      for (const row of below) if (!isBlank(row.cells)) yield toRow(row);
      for (let next = await source.next(); !next.done; next = await source.next()) {
        if (!isBlank(next.value.cells)) yield toRow(next.value);
      }
    } finally {
      // A reader that stops early (a preview) lets go of the file.
      await source.return?.(undefined);
    }
  }

  return { ...info, headerRow: header.rowNumber, headers, rows: rows() };
}

async function collect(stream: SheetStream): Promise<ParsedSheet> {
  const rows: ParsedRow[] = [];
  for await (const row of stream.rows) rows.push(row);
  return { ...stream, rows };
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------

/** The separator a file uses: whichever of , ; tab | appears most in its first lines. */
export function guessDelimiter(sample: string): string {
  const lines = sample
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .slice(0, 10);
  let best = { delimiter: ",", count: 0 };
  for (const delimiter of [",", ";", "\t", "|"]) {
    let count = 0;
    for (const line of lines) {
      let quoted = false;
      for (const char of line) {
        if (char === '"') quoted = !quoted;
        else if (char === delimiter && !quoted) count++;
      }
    }
    if (count > best.count) best = { delimiter, count };
  }
  return best.delimiter;
}

/** The file as text, a piece at a time. Letters cut in half between pieces are put back together. */
async function* textChunks(input: FileInput): AsyncGenerator<string> {
  // Papa Parse slows down badly on one huge piece of text, so nothing bigger than this goes in.
  const PIECE = 64 * 1024;
  function* sliced(text: string): Generator<string> {
    for (let i = 0; i < text.length; i += PIECE) yield text.slice(i, i + PIECE);
  }
  if (typeof input === "string") {
    yield* sliced(input);
    return;
  }
  const decoder = new TextDecoder("utf-8");
  const pieces: AsyncIterable<unknown> | Iterable<unknown> =
    input instanceof Readable ? input : [input];
  for await (const piece of pieces) {
    yield* sliced(
      typeof piece === "string" ? piece : decoder.decode(piece as Uint8Array, { stream: true }),
    );
  }
  yield* sliced(decoder.decode());
}

async function* csvRecords(input: FileInput): AsyncGenerator<RawRow> {
  const chunks = textChunks(input);
  // The first piece decides the separator, then goes to the parser with the rest.
  const first = await chunks.next();
  if (first.done) return;
  async function* all(): AsyncGenerator<string> {
    yield first.value as string;
    yield* chunks;
  }
  const source = Readable.from(all(), { objectMode: false, encoding: "utf8" });

  // Papa Parse's Node stream: text in, one array of cells out per record. It copes with
  // quoted commas and line breaks, and never holds more than a piece of the file.
  const parser = Papa.parse(Papa.NODE_STREAM_INPUT, {
    skipEmptyLines: false,
    delimiter: guessDelimiter(first.value),
  });
  source.on("error", (err) => parser.destroy(err));
  source.pipe(parser);

  let rowNumber = 0;
  try {
    for await (const record of parser as AsyncIterable<unknown[]>) {
      rowNumber++;
      const cells = record.map((cell) => (cell == null ? "" : String(cell)));
      // Excel saves UTF-8 CSVs with a byte-order mark in front of the first cell.
      if (rowNumber === 1 && cells[0]?.startsWith("﻿")) cells[0] = cells[0].slice(1);
      yield { rowNumber, cells };
    }
  } finally {
    source.destroy();
    if (input instanceof Readable) input.destroy();
  }
}

/** Opens a CSV for reading row by row. */
export function openCsv(input: FileInput, options: ParseOptions = {}): Promise<SheetStream> {
  return openTable(csvRecords(input), options, { tabs: [], tab: null });
}

/** Reads a whole CSV. */
export async function parseCsv(input: FileInput, options: ParseOptions = {}): Promise<ParsedSheet> {
  return collect(await openCsv(input, options));
}

// ---------------------------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

/** A cell's value as the text a person would expect to see. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") {
    // Trims binary noise such as 1170.0000000000002 without touching whole numbers.
    return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    // Excel dates have no timezone; ExcelJS reads them as UTC.
    const date = `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
    const hasTime = value.getUTCHours() + value.getUTCMinutes() + value.getUTCSeconds() > 0;
    return hasTime ? `${date} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}` : date;
  }
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("formula" in value || "sharedFormula" in value) {
    return cellText((value as { result?: ExcelJS.CellValue }).result ?? null);
  }
  if ("text" in value) return cellText(value.text as ExcelJS.CellValue);
  return ""; // error cells such as #N/A
}

function worksheetRows(sheet: ExcelJS.Worksheet, limit = Infinity): RawRow[] {
  const rows: RawRow[] = [];
  const last = Math.min(sheet.rowCount, limit);
  const width = sheet.columnCount;
  for (let r = 1; r <= last; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= width; c++) {
      const cell = row.getCell(c);
      if (cell.isMerged && cell.master.address !== cell.address) {
        // A cell merged down a column means "same as above", so the value is filled down.
        // Cells merged across a row are one wide cell (a title), so only the first has it.
        cells.push(cell.master.col === cell.col ? cellText(cell.master.value) : "");
      } else {
        cells.push(cellText(cell.value));
      }
    }
    rows.push({ rowNumber: r, cells });
  }
  return rows;
}

/** The tab that looks most like a list of leads: the one whose header has the most lead words. */
function guessTab(workbook: ExcelJS.Workbook): ExcelJS.Worksheet | undefined {
  let best: { sheet: ExcelJS.Worksheet; score: number } | undefined;
  for (const sheet of workbook.worksheets) {
    const head = worksheetRows(sheet, LOOKAHEAD).map((row) => row.cells);
    const headerIndex = findHeaderRow(head);
    if (headerIndex < 0) continue;
    const score = head[headerIndex].filter((cell) => LEAD_WORDS.test(cell)).length;
    if (!best || score > best.score) best = { sheet, score };
  }
  return best?.sheet;
}

/** Opens one tab of a workbook. The workbook is read into memory; the rows come out one by one. */
export async function openXlsx(
  input: Uint8Array,
  options: ParseOptions = {},
): Promise<SheetStream> {
  const workbook = new ExcelJS.Workbook();
  try {
    const bytes = Buffer.from(input);
    await workbook.xlsx.load(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  } catch {
    throw new UserError("This file isn't a readable Excel workbook (.xlsx).");
  }
  const tabs = workbook.worksheets.map((sheet) => sheet.name);
  if (tabs.length === 0) throw new UserError("This workbook has no tabs.");

  const sheet = options.tab ? workbook.getWorksheet(options.tab) : guessTab(workbook);
  if (!sheet) {
    throw new UserError(
      options.tab ? `There is no tab called "${options.tab}".` : "This workbook is empty.",
    );
  }
  const rows = worksheetRows(sheet);
  async function* source(): AsyncGenerator<RawRow> {
    yield* rows;
  }
  return openTable(source(), options, { tabs, tab: sheet.name });
}

/** Reads a whole tab of a workbook. */
export async function parseXlsx(
  input: Uint8Array,
  options: ParseOptions = {},
): Promise<ParsedSheet> {
  return collect(await openXlsx(input, options));
}

// ---------------------------------------------------------------------------------------------
// Rows that are already text (a live sheet read through SheetProvider)
// ---------------------------------------------------------------------------------------------

/** Opens rows read from a live sheet. `rows[0]` is the sheet's first row. */
export function openRows(
  rows: string[][],
  options: ParseOptions = {},
  info: Pick<SheetInfo, "tabs" | "tab"> = { tabs: [], tab: null },
): Promise<SheetStream> {
  async function* source(): AsyncGenerator<RawRow> {
    for (let i = 0; i < rows.length; i++) yield { rowNumber: i + 1, cells: rows[i] };
  }
  return openTable(source(), options, info);
}

/** The file kind for a file name, or null when it isn't one we read. */
export function fileKind(fileName: string): FileKind | null {
  const extension = fileName.toLowerCase().split(".").pop();
  if (extension === "xlsx") return "xlsx";
  if (extension === "csv" || extension === "tsv" || extension === "txt") return "csv";
  return null;
}

async function toBuffer(input: FileInput): Promise<Buffer> {
  if (typeof input === "string") return Buffer.from(input);
  if (!(input instanceof Readable)) return Buffer.from(input);
  const chunks: Buffer[] = [];
  for await (const chunk of input) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** Opens a file of either kind. */
export async function openFile(
  kind: FileKind,
  input: FileInput,
  options: ParseOptions = {},
): Promise<SheetStream> {
  return kind === "xlsx" ? openXlsx(await toBuffer(input), options) : openCsv(input, options);
}
