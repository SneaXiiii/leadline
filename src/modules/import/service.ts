import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { schema, type Db } from "@/db";
import { requireRole } from "@/lib/auth/roles";
import type { AppUser } from "@/lib/auth/users";
import { UserError } from "@/lib/errors";
import { parseCountry } from "@/modules/leads/contact";
import {
  FileNotFoundError,
  MAX_UPLOAD_BYTES,
  parseSheetId,
  SheetNotFoundError,
  type Providers,
} from "@/providers";
import { checkMapping, guessMapping, rowHash, rowMapper, type ColumnMapping } from "./mapping";
import { fileKind, openCsv, openRows, openXlsx, type ParsedRow, type SheetStream } from "./parse";

const { imports, sources, leads, leadSourceLinks, activities, workspaces, users } = schema;

export type Import = typeof imports.$inferSelect;
export type ImportDeps = Pick<Providers, "files" | "sheet" | "clock">;

/**
 * True for an error of the named class. Checked by name, not `instanceof`: in development a
 * hot reload gives the app a second copy of a class, and long-lived providers keep the first.
 */
const isNamed = (err: unknown, name: string) => err instanceof Error && err.name === name;
const isSheetNotFound = (err: unknown) => isNamed(err, SheetNotFoundError.name);
const isFileNotFound = (err: unknown) => isNamed(err, FileNotFoundError.name);
const isUserError = (err: unknown): err is UserError => isNamed(err, UserError.name);

/** Rows shown on the mapping screen. */
const SAMPLE_ROWS = 5;
const MB = 1024 * 1024;

/** Importing is for managers and admins; reps work the leads once they are in. */
const IMPORT_ROLE = "manager";

function describeSize(bytes: number): string {
  return bytes >= MB
    ? `${Math.round(bytes / MB)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function findImport(db: Db, workspaceId: string, importId: string): Promise<Import> {
  const [row] = /^[0-9a-f-]{36}$/i.test(importId)
    ? await db
        .select()
        .from(imports)
        .where(and(eq(imports.id, importId), eq(imports.workspaceId, workspaceId)))
    : [];
  if (!row) throw new UserError("That import doesn't exist.");
  return row;
}

// ---------------------------------------------------------------------------------------------
// Reading the file or sheet behind an import
// ---------------------------------------------------------------------------------------------

async function readAll(stream: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

async function openSource(
  deps: ImportDeps,
  source: Pick<Import, "kind" | "externalId">,
  options: { tab?: string | null; headerRow?: number | null },
): Promise<SheetStream> {
  const parseOptions = {
    tab: options.tab ?? undefined,
    headerRow: options.headerRow ?? undefined,
  };
  switch (source.kind) {
    case "upload_csv":
      return openCsv(await deps.files.read(source.externalId), parseOptions);
    case "upload_xlsx":
      return openXlsx(await readAll(await deps.files.read(source.externalId)), parseOptions);
    case "google_sheet": {
      const tabs = await deps.sheet.listTabs(source.externalId);
      const tab = parseOptions.tab ?? tabs[0];
      if (!tab) throw new UserError("This sheet has no tabs.");
      if (!tabs.includes(tab)) throw new UserError(`There is no tab called "${tab}".`);
      const rows = await deps.sheet.readRows(source.externalId, tab);
      return openRows(rows, { headerRow: parseOptions.headerRow }, { tabs, tab });
    }
    case "excel_online":
      throw new UserError("Excel on OneDrive isn't supported yet.");
  }
}

/** Reads the whole sheet once: its shape, its first rows, and how many lead rows it has. */
async function preview(
  deps: ImportDeps,
  source: Pick<Import, "kind" | "externalId">,
  options: { tab?: string | null; headerRow?: number | null },
) {
  const sheet = await openSource(deps, source, options);
  const sampleRows: string[][] = [];
  let totalRows = 0;
  for await (const row of sheet.rows) {
    if (sampleRows.length < SAMPLE_ROWS) sampleRows.push(row.values);
    totalRows++;
  }
  if (totalRows === 0) throw new UserError("There are no rows under the header row.");
  return {
    tabs: sheet.tabs,
    tab: sheet.tab,
    headerRow: sheet.headerRow,
    headers: sheet.headers,
    sampleRows,
    totalRows,
  };
}

/** What earlier imports in this workspace did with each column header; the newest wins. */
async function rememberedMapping(db: Db, workspaceId: string): Promise<ColumnMapping> {
  const rows = await db
    .select({ columnMapping: sources.columnMapping })
    .from(sources)
    .where(eq(sources.workspaceId, workspaceId))
    .orderBy(asc(sources.createdAt));
  return Object.assign({}, ...rows.map((row) => row.columnMapping));
}

/** Stores what was found in the sheet and a first guess at the mapping; the import is ready to map. */
async function saveFound(
  db: Db,
  row: Import,
  found: Awaited<ReturnType<typeof preview>>,
): Promise<Import> {
  const remembered = await rememberedMapping(db, row.workspaceId);
  const [updated] = await db
    .update(imports)
    .set({
      ...found,
      status: "ready",
      error: null,
      columnMapping: guessMapping(found.headers, found.sampleRows, remembered),
    })
    .where(eq(imports.id, row.id))
    .returning();
  return updated;
}

// ---------------------------------------------------------------------------------------------
// 1.1 Upload
// ---------------------------------------------------------------------------------------------

/**
 * First step of an upload: checks the file's name and size, then hands back a one-time address
 * the browser sends the file to. Nothing is read yet.
 */
export async function createUpload(
  db: Db,
  files: ImportDeps["files"],
  actor: AppUser | null,
  input: { fileName: string; size: number },
): Promise<{ importId: string; uploadUrl: string }> {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  const fileName = input.fileName.trim().split(/[\\/]/).pop() ?? "";
  if (!fileName) throw new UserError("Choose a file to upload.");
  if (fileName.length > 200) throw new UserError("That file name is too long.");

  const kind = fileKind(fileName);
  if (!kind) {
    throw new UserError(
      /\.xls$/i.test(fileName)
        ? "Old Excel files (.xls) aren't supported. Save it as .xlsx or .csv and try again."
        : "Upload an Excel file (.xlsx) or a CSV file (.csv).",
    );
  }
  if (!Number.isFinite(input.size) || input.size <= 0) throw new UserError("That file is empty.");
  if (input.size > MAX_UPLOAD_BYTES) {
    throw new UserError(
      `That file is ${describeSize(input.size)}. The limit is ${describeSize(MAX_UPLOAD_BYTES)}; ` +
        "split it into smaller files.",
    );
  }

  const importId = randomUUID();
  // Storage keys are plain ASCII; the real name is kept on the import.
  const safeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const path = `${workspaceId}/${importId}/${safeName}`;
  const uploadUrl = await files.createUploadUrl(path);
  await db.insert(imports).values({
    id: importId,
    workspaceId,
    kind: kind === "xlsx" ? "upload_xlsx" : "upload_csv",
    fileName,
    externalId: path,
    sizeBytes: Math.round(input.size),
    status: "uploading",
    createdBy: actor!.id,
  });
  return { importId, uploadUrl };
}

/**
 * Second step, once the browser has sent the file: checks what actually arrived (its real size,
 * and that it reads as a spreadsheet), then gets it ready for the mapping screen.
 */
export async function finishUpload(
  db: Db,
  deps: ImportDeps,
  actor: AppUser | null,
  importId: string,
): Promise<Import> {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  const row = await findImport(db, workspaceId, importId);
  if (row.status !== "uploading") return row;

  const refuse = async (message: string): Promise<never> => {
    await deps.files.remove(row.externalId).catch(() => {});
    await db
      .update(imports)
      .set({ status: "failed", error: message })
      .where(eq(imports.id, row.id));
    throw new UserError(message);
  };

  const size = await deps.files.size(row.externalId);
  if (size === null) throw new UserError("The file didn't arrive. Try uploading it again.");
  if (size > MAX_UPLOAD_BYTES) {
    return refuse(
      `That file is ${describeSize(size)}. The limit is ${describeSize(MAX_UPLOAD_BYTES)}.`,
    );
  }
  if (row.kind === "upload_csv") {
    // A CSV is text. Zero bytes mean a binary file (or Excel's UTF-16 "Unicode text").
    const stream = await deps.files.read(row.externalId);
    let head = Buffer.alloc(0);
    for await (const chunk of stream) {
      head = Buffer.concat([head, Buffer.from(chunk as Uint8Array)]);
      if (head.length >= 4096) break;
    }
    stream.destroy();
    if (head.includes(0)) {
      return refuse('That isn\'t a plain text CSV. In Excel, use "Save as" and pick "CSV UTF-8".');
    }
  }

  let found: Awaited<ReturnType<typeof preview>>;
  try {
    found = await preview(deps, row, {});
  } catch (err) {
    if (isUserError(err)) return refuse(err.message);
    throw err;
  }
  // The size the browser claimed is replaced by the size that arrived.
  await db.update(imports).set({ sizeBytes: size }).where(eq(imports.id, row.id));
  return saveFound(db, row, found);
}

// ---------------------------------------------------------------------------------------------
// 1.7 Live sheets
// ---------------------------------------------------------------------------------------------

/** Starts an import from a live Google Sheet, given its link. Ends on the same mapping screen. */
export async function connectSheet(
  db: Db,
  deps: ImportDeps,
  actor: AppUser | null,
  input: { link: string },
): Promise<Import> {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  const sheetId = parseSheetId(input.link);
  if (!sheetId) throw new UserError("Paste the link to a Google Sheet.");

  const source = { kind: "google_sheet" as const, externalId: sheetId };
  let found: Awaited<ReturnType<typeof preview>>;
  try {
    found = await preview(deps, source, {});
  } catch (err) {
    if (isSheetNotFound(err)) {
      throw new UserError("That sheet wasn't found. Check the link and that it is shared.");
    }
    throw err;
  }
  const [row] = await db
    .insert(imports)
    .values({
      ...source,
      workspaceId,
      fileName: `Google Sheet · ${found.tab}`,
      status: "uploading",
      createdBy: actor!.id,
    })
    .returning();
  return saveFound(db, row, found);
}

// ---------------------------------------------------------------------------------------------
// 1.5 Mapping
// ---------------------------------------------------------------------------------------------

/** Re-reads the sheet with a different tab or header row, and guesses the mapping again. */
export async function setSheetOptions(
  db: Db,
  deps: ImportDeps,
  actor: AppUser | null,
  importId: string,
  options: { tab?: string | null; headerRow?: number | null },
): Promise<Import> {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  const row = await findImport(db, workspaceId, importId);
  if (row.status !== "ready") throw new UserError("This import has already started.");
  if (
    options.headerRow != null &&
    !(Number.isInteger(options.headerRow) && options.headerRow >= 1)
  ) {
    throw new UserError("The header row must be a row number.");
  }
  const tab = options.tab ?? row.tab;
  // A different tab has its own header row, so the current one is forgotten and looked for
  // again, unless the user changed the header row in the same step.
  const sameTab = tab === row.tab;
  const headerRow =
    options.headerRow != null && (sameTab || options.headerRow !== row.headerRow)
      ? options.headerRow
      : sameTab
        ? row.headerRow
        : null;
  const found = await preview(deps, row, { tab, headerRow });
  const updated = await saveFound(db, row, found);
  if (row.kind === "google_sheet") {
    await db
      .update(imports)
      .set({ fileName: `Google Sheet · ${found.tab}` })
      .where(eq(imports.id, row.id));
  }
  return updated;
}

/**
 * Saves the mapping and queues the import. `enqueue` hands the import to the worker; it is
 * passed in so tests can run the import themselves.
 */
export async function startImport(
  db: Db,
  actor: AppUser | null,
  importId: string,
  input: { mapping: ColumnMapping; defaultCountry?: string | null },
  enqueue: (importId: string) => Promise<unknown>,
): Promise<Import> {
  const member = requireRole(actor, IMPORT_ROLE);
  const { workspaceId } = member.membership;

  let defaultCountry: string | null = null;
  if (input.defaultCountry?.trim()) {
    defaultCountry = parseCountry(input.defaultCountry);
    if (!defaultCountry) throw new UserError("Pick a default country from the list.");
  }

  const queued = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(imports)
      .where(and(eq(imports.id, importId), eq(imports.workspaceId, workspaceId)))
      .for("update");
    if (!row) throw new UserError("That import doesn't exist.");
    if (row.status !== "ready") throw new UserError("This import has already started.");
    const mapping = checkMapping(row.headers, input.mapping);

    const [source] = await tx
      .insert(sources)
      .values({
        workspaceId,
        kind: row.kind,
        name: row.fileName,
        externalId: row.externalId,
        tab: row.tab,
        headerRow: row.headerRow,
        columnMapping: mapping,
        createdBy: member.id,
      })
      .returning({ id: sources.id });
    // The first import's country becomes the workspace default, so later imports start with it.
    if (defaultCountry) {
      await tx
        .update(workspaces)
        .set({ defaultCountry })
        .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.defaultCountry)));
    }
    const [updated] = await tx
      .update(imports)
      .set({
        status: "queued",
        columnMapping: mapping,
        defaultCountry,
        sourceId: source.id,
        processedRows: 0,
        importedRows: 0,
        skippedRows: 0,
        flaggedRows: 0,
      })
      .where(eq(imports.id, row.id))
      .returning();
    return updated;
  });

  try {
    await enqueue(queued.id);
  } catch (err) {
    await failImport(db, queued.id, "The import couldn't be queued. Please try again.");
    throw err;
  }
  return queued;
}

// ---------------------------------------------------------------------------------------------
// 1.3 The import itself, run by the worker
// ---------------------------------------------------------------------------------------------

export interface ImportOutcome {
  status: Import["status"];
  imported: number;
  skipped: number;
  flagged: number;
}

/** Marks an import failed with a message the user will see. */
export async function failImport(db: Db, importId: string, message: string): Promise<void> {
  await db
    .update(imports)
    .set({ status: "failed", error: message, finishedAt: new Date() })
    .where(and(eq(imports.id, importId), inArray(imports.status, ["queued", "running"])));
}

/**
 * Reads the sheet and creates the leads, a batch at a time. Each batch and the progress count
 * are saved together, so the UI can show progress and a retry after a crash carries on from
 * the last finished batch instead of importing rows twice.
 */
export async function runImport(
  db: Db,
  deps: ImportDeps,
  importId: string,
  options: { batchSize?: number } = {},
): Promise<ImportOutcome> {
  const batchSize = options.batchSize ?? 1000;
  const [row] = await db.select().from(imports).where(eq(imports.id, importId));
  if (!row) throw new Error(`Import ${importId} doesn't exist`);
  const outcome = (r: Import): ImportOutcome => ({
    status: r.status,
    imported: r.importedRows,
    skipped: r.skippedRows,
    flagged: r.flaggedRows,
  });
  if (row.status === "done" || row.status === "failed") return outcome(row);
  if (row.status !== "queued" && row.status !== "running") {
    throw new Error(`Import ${importId} is ${row.status}, not queued`);
  }
  if (!row.sourceId) throw new Error(`Import ${importId} has no source`);
  const sourceId = row.sourceId;

  await db
    .update(imports)
    .set({ status: "running", startedAt: row.startedAt ?? deps.clock.now() })
    .where(eq(imports.id, row.id));

  try {
    const sheet = await openSource(deps, row, row);
    const toLead = rowMapper(sheet.headers, row.columnMapping, {
      defaultCountry: row.defaultCountry,
    });

    const flush = async (batch: ParsedRow[]) => {
      const now = deps.clock.now();
      const newLeads: (typeof leads.$inferInsert)[] = [];
      const links: (typeof leadSourceLinks.$inferInsert)[] = [];
      const history: (typeof activities.$inferInsert)[] = [];
      let flagged = 0;
      for (const { rowNumber, values } of batch) {
        const lead = toLead(values);
        if (!lead) continue;
        const id = randomUUID();
        if (lead.review.phone || lead.review.email) flagged++;
        newLeads.push({
          id,
          workspaceId: row.workspaceId,
          ...lead,
          createdAt: now,
          updatedAt: now,
        });
        links.push({
          workspaceId: row.workspaceId,
          leadId: id,
          sourceId,
          rowHash: rowHash(values),
          rowNumber,
          createdAt: now,
        });
        history.push({
          workspaceId: row.workspaceId,
          leadId: id,
          actorId: null,
          type: "import",
          data: { sourceId, importId: row.id, row: rowNumber },
          occurredAt: now,
          createdAt: now,
        });
      }
      await db.transaction(async (tx) => {
        if (newLeads.length > 0) {
          await tx.insert(leads).values(newLeads);
          await tx.insert(leadSourceLinks).values(links);
          await tx.insert(activities).values(history);
        }
        await tx
          .update(imports)
          .set({
            processedRows: sql`${imports.processedRows} + ${batch.length}`,
            importedRows: sql`${imports.importedRows} + ${newLeads.length}`,
            skippedRows: sql`${imports.skippedRows} + ${batch.length - newLeads.length}`,
            flaggedRows: sql`${imports.flaggedRows} + ${flagged}`,
          })
          .where(eq(imports.id, row.id));
      });
    };

    let seen = 0;
    let batch: ParsedRow[] = [];
    for await (const parsed of sheet.rows) {
      seen++;
      // Rows a previous attempt already saved.
      if (seen <= row.processedRows) continue;
      batch.push(parsed);
      if (batch.length >= batchSize) {
        await flush(batch);
        batch = [];
      }
    }
    if (batch.length > 0) await flush(batch);

    const [done] = await db
      .update(imports)
      .set({ status: "done", totalRows: seen, finishedAt: deps.clock.now(), error: null })
      .where(eq(imports.id, row.id))
      .returning();
    await db
      .update(sources)
      .set({ lastSyncedAt: deps.clock.now() })
      .where(eq(sources.id, sourceId));
    return outcome(done);
  } catch (err) {
    // Problems with the file itself won't go away on a retry, so the import ends here.
    const message = isUserError(err)
      ? err.message
      : isFileNotFound(err)
        ? "The uploaded file is no longer in storage. Upload it again."
        : isSheetNotFound(err)
          ? "The sheet or tab no longer exists."
          : null;
    if (message === null) throw err;
    await failImport(db, row.id, message);
    const [failed] = await db.select().from(imports).where(eq(imports.id, row.id));
    return outcome(failed);
  }
}

// ---------------------------------------------------------------------------------------------
// Reading imports
// ---------------------------------------------------------------------------------------------

export async function getImport(db: Db, actor: AppUser | null, importId: string): Promise<Import> {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  return findImport(db, workspaceId, importId);
}

/** The workspace's imports, newest first. */
export async function listImports(db: Db, actor: AppUser | null, limit = 20) {
  const { workspaceId } = requireRole(actor, IMPORT_ROLE).membership;
  return db
    .select({
      id: imports.id,
      fileName: imports.fileName,
      kind: imports.kind,
      status: imports.status,
      totalRows: imports.totalRows,
      importedRows: imports.importedRows,
      flaggedRows: imports.flaggedRows,
      error: imports.error,
      createdAt: imports.createdAt,
      createdBy: users.name,
    })
    .from(imports)
    .leftJoin(users, eq(users.id, imports.createdBy))
    .where(eq(imports.workspaceId, workspaceId))
    .orderBy(desc(imports.createdAt))
    .limit(limit);
}

/** The country new imports start with: the workspace's default. */
export async function workspaceDefaultCountry(db: Db, workspaceId: string): Promise<string | null> {
  const [row] = await db
    .select({ defaultCountry: workspaces.defaultCountry })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row?.defaultCountry ?? null;
}
