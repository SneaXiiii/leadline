import { newId, schema, type Db, type Transaction } from "@leadline/db";
import { eq, sql } from "drizzle-orm";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import type { FileStore } from "../providers/file-store.ts";
import type { HttpClient } from "../providers/http.ts";
import { asActor, found } from "../records/shared.ts";
import {
  importById,
  importFromLink,
  importTab,
  importUpload,
  MAX_IMPORT_BYTES,
  type ImportTarget,
} from "../schemas/imports.ts";
import { detectFileType, extensionOf } from "../timeline/file-type.ts";
import type { Member } from "../workspaces/membership.ts";
import { fetchGoogleSheet } from "./google-sheets.ts";
import { listTabs, parseCsv, parseXlsx, type SheetTable } from "./parse.ts";

const { imports } = schema;

export interface ImportSummary {
  id: string;
  source: "file" | "google_sheet";
  fileName: string;
  fileType: "csv" | "xlsx";
  tabs: string[];
  tab: string | null;
  headers: string[];
  headerRow: number;
  totalRows: number;
  /** The first few rows, for examples in the mapping step. */
  sample: string[][];
  target: ImportTarget | null;
  /** Column header → field key, once mapped. */
  mapping: Record<string, string>;
  status: (typeof schema.importStatus.enumValues)[number];
  /** What the rows do, once checked; what they did, once run. */
  counts: schema.ImportCounts;
  processedRows: number;
  /** Why it failed, in words for people. */
  failure: string | null;
  version: number;
  createdAt: Date;
}

/** How many rows are kept as examples for the mapping step. */
const SAMPLE_ROWS = 3;
const sampleOf = (table: SheetTable) => table.rows.slice(0, SAMPLE_ROWS).map((r) => r.cells);

const CONTENT_TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

/** Text in a single-byte encoding (Windows-1252 from older Excel): no control bytes. */
function isLegacyText(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if ((byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) || byte === 0x7f) {
      return false;
    }
  }
  return bytes.length > 0;
}

/** Which kind of sheet the file is, by its content; refuses anything else with a reason. */
export function sheetFileType(fileName: string, bytes: Uint8Array): "csv" | "xlsx" {
  if (bytes.length === 0) throw new ValidationError("That file is empty.");
  if (bytes.length > MAX_IMPORT_BYTES) {
    throw new ValidationError("Sheets can be up to 20 MB. Split the file and import each part.");
  }
  const extension = extensionOf(fileName);
  if (extension === "xls") {
    throw new ValidationError(
      "Old .xls files can't be read. In Excel, choose Save As, pick .xlsx, and upload that.",
    );
  }
  if (extension !== "csv" && extension !== "xlsx") {
    throw new ValidationError("Upload a .csv or .xlsx file.");
  }
  const detected = detectFileType(bytes);
  const kind =
    detected?.label === "Excel workbook"
      ? "xlsx"
      : detected?.label === "text" || (!detected && isLegacyText(bytes))
        ? "csv"
        : null;
  if (kind !== extension) {
    throw new ValidationError(
      kind
        ? `That file is really a .${kind} file, but it's named .${extension}. Check it and try again.`
        : `That file isn't a real .${extension} file. Check it and try again.`,
    );
  }
  return kind;
}

/** The first tab with a table, and the tab names, for a workbook. */
async function firstTable(
  bytes: Uint8Array,
): Promise<{ tabs: string[]; tab: string; table: SheetTable }> {
  const tabs = (await listTabs(bytes)).map((t) => t.name);
  for (const tab of tabs) {
    const table = await parseXlsx(bytes, tab);
    if (table.rows.length > 0) return { tabs, tab, table };
  }
  throw new ValidationError("There are no rows to import in that file.");
}

export const summaryColumns = {
  id: imports.id,
  source: imports.source,
  fileName: imports.fileName,
  fileType: imports.fileType,
  tabs: imports.tabs,
  tab: imports.tab,
  headers: imports.headers,
  headerRow: imports.headerRow,
  totalRows: imports.totalRows,
  sample: imports.sample,
  target: imports.target,
  mapping: imports.mapping,
  status: imports.status,
  counts: imports.counts,
  processedRows: imports.processedRows,
  failure: imports.failure,
  version: imports.version,
  createdAt: imports.createdAt,
};

interface NewImport {
  fileName: string;
  bytes: Uint8Array;
  source: "file" | "google_sheet";
  sourceUrl?: string;
}

async function createImport(
  db: Db,
  actor: Member,
  { fileName, bytes, source, sourceUrl }: NewImport,
  store: FileStore,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const fileType = sheetFileType(fileName, bytes);
  let tabs: string[] = [];
  let tab: string | null = null;
  let table: SheetTable;
  if (fileType === "xlsx") {
    ({ tabs, tab, table } = await firstTable(bytes));
  } else {
    table = parseCsv(bytes);
    if (table.rows.length === 0) {
      throw new ValidationError("There are no rows to import in that file.");
    }
  }
  return asActor(db, actor, async (tx) => {
    const id = newId();
    const storagePath = `${actor.workspaceId}/${id}.${fileType}`;
    const [row] = await tx
      .insert(imports)
      .values({
        id,
        workspaceId: actor.workspaceId,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        source,
        fileName,
        fileType,
        sizeBytes: bytes.length,
        storagePath,
        sourceUrl: sourceUrl ?? null,
        tabs,
        tab,
        headers: table.headers,
        headerRow: table.headerRow,
        totalRows: table.rows.length,
        sample: sampleOf(table),
      })
      .returning(summaryColumns);
    // In the same transaction: if the upload fails, the row goes too.
    await store.put(storagePath, bytes, CONTENT_TYPES[fileType]);
    return found(row, "import");
  });
}

/** Starts an import from an uploaded .csv or .xlsx file. */
export async function uploadImport(
  db: Db,
  actor: Member,
  input: unknown,
  bytes: Uint8Array,
  store: FileStore,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { fileName } = importUpload.parse(input);
  return createImport(db, actor, { fileName, bytes, source: "file" }, store);
}

/** Starts an import from a Google Sheet shared by link. */
export async function importGoogleSheet(
  db: Db,
  actor: Member,
  input: unknown,
  deps: { files: FileStore; http: HttpClient },
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { link } = importFromLink.parse(input);
  const bytes = await fetchGoogleSheet(link, { http: deps.http });
  return createImport(
    db,
    actor,
    { fileName: "Google Sheet.csv", bytes, source: "google_sheet", sourceUrl: link },
    deps.files,
  );
}

/** One import, for anyone in its workspace. */
export async function getImport(db: Db, actor: Member, input: unknown): Promise<ImportSummary> {
  assertCan(actor, "records.read");
  const { id } = importById.parse(input);
  return asActor(db, actor, async (tx) => {
    const [row] = await tx.select(summaryColumns).from(imports).where(eq(imports.id, id));
    if (!row) throw new NotFoundError("That import isn't here.");
    return row;
  });
}

/** Locks an import that hasn't run yet, for a change to its tab or mapping. */
export async function lockUnrunImport(tx: Transaction, id: string) {
  const [row] = await tx.select().from(imports).where(eq(imports.id, id)).for("update");
  if (!row) throw new NotFoundError("That import isn't here.");
  if (row.status !== "uploaded" && row.status !== "ready") {
    throw new ConflictError("This import has already run, so it can't be changed.");
  }
  return row;
}

/** Imports another tab of a workbook: its headers, rows and examples replace the first tab's. */
export async function chooseImportTab(
  db: Db,
  actor: Member,
  input: unknown,
  store: FileStore,
): Promise<ImportSummary> {
  assertCan(actor, "imports.manage");
  const { id, tab } = importTab.parse(input);
  return asActor(db, actor, async (tx) => {
    const current = await lockUnrunImport(tx, id);
    if (current.fileType !== "xlsx" || !current.tabs.includes(tab)) {
      throw new ValidationError(`There's no tab called "${tab}" in that file.`);
    }
    const table = await parseXlsx(await store.get(current.storagePath), tab);
    if (table.rows.length === 0) {
      throw new ValidationError(`There are no rows to import in the "${tab}" tab.`);
    }
    const [row] = await tx
      .update(imports)
      .set({
        tab,
        headers: table.headers,
        headerRow: table.headerRow,
        totalRows: table.rows.length,
        sample: sampleOf(table),
        target: null,
        mapping: {},
        status: "uploaded",
        updatedBy: actor.userId,
        version: sql`${imports.version} + 1`,
      })
      .where(eq(imports.id, id))
      .returning(summaryColumns);
    return found(row, "import");
  });
}
