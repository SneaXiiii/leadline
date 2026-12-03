import { Readable } from "node:stream";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { schema, type Db } from "@/db";
import { demoSheet } from "@/lib/dev/fake-sheet";
import { findAppUser, type AppUser, type Role } from "@/lib/auth/users";
import { ForbiddenError, UserError } from "@/lib/errors";
import {
  createProviders,
  FakeSheetProvider,
  MAX_UPLOAD_BYTES,
  MemoryFileStore,
  supabaseFileStoreFromEnv,
  type FileStore,
} from "@/providers";
import { test } from "@/test/db";
import { makeMember, makeWorkspace } from "@/test/factories";
import {
  BIG_CSV,
  BIG_CSV_ROWS,
  bigCsv,
  csvFixtures,
  fixtureManifest,
  xlsxFixtures,
} from "@/test/fixture-files";
import { SKIP } from "./mapping";
import {
  connectSheet,
  createUpload,
  finishUpload,
  getImport,
  listImports,
  runImport,
  setSheetOptions,
  startImport,
  type Import,
  type ImportDeps,
} from "./service";

const { imports, leads, leadSourceLinks, activities, sources, workspaces } = schema;

let fixtures: Record<string, Buffer>;
beforeAll(async () => {
  fixtures = {
    ...Object.fromEntries(
      Object.entries(csvFixtures()).map(([name, text]) => [name, Buffer.from(text, "utf8")]),
    ),
    ...(await xlsxFixtures()),
  };
});

async function member(db: Db, role: Role, workspaceId?: string): Promise<AppUser> {
  const id = workspaceId ?? (await makeWorkspace(db)).id;
  return (await findAppUser(db, (await makeMember(db, id, role)).id))!;
}

/** Fresh fakes: files in memory, an empty fake sheet and a clock that stands still. */
function fakeDeps(): ImportDeps & { files: MemoryFileStore; sheet: FakeSheetProvider } {
  const providers = createProviders("fake");
  return providers as unknown as ImportDeps & { files: MemoryFileStore; sheet: FakeSheetProvider };
}

/** Uploads a file the way the app does, with the storage step done by hand. */
async function upload(db: Db, deps: ImportDeps, actor: AppUser, fileName: string, bytes: Buffer) {
  const { importId } = await createUpload(db, deps.files, actor, { fileName, size: bytes.length });
  const [row] = await db.select().from(imports).where(eq(imports.id, importId));
  await deps.files.put(row.externalId, bytes);
  return finishUpload(db, deps, actor, importId);
}

const noQueue = async () => {};

async function importFile(
  db: Db,
  deps: ImportDeps,
  actor: AppUser,
  fileName: string,
  bytes: Buffer,
  defaultCountry: string | null = "PK",
) {
  const ready = await upload(db, deps, actor, fileName, bytes);
  await startImport(db, actor, ready.id, { mapping: ready.columnMapping, defaultCountry }, noQueue);
  const outcome = await runImport(db, deps, ready.id);
  return { importId: ready.id, outcome, row: await getImport(db, actor, ready.id) };
}

const leadsIn = (db: Db, workspaceId: string) =>
  db.select().from(leads).where(eq(leads.workspaceId, workspaceId));

// ---------------------------------------------------------------------------------------------
// 1.1 File upload to storage, with size and type limits
// ---------------------------------------------------------------------------------------------

describe("file upload to storage (local Supabase Storage)", () => {
  // The real thing: a signed upload URL from storage, and a PUT to it like the browser does.
  const storage = supabaseFileStoreFromEnv();
  const stored: string[] = [];
  afterAll(async () => {
    await Promise.all(stored.map((path) => storage.remove(path).catch(() => {})));
  });
  const deps = (): ImportDeps => ({ ...fakeDeps(), files: storage });

  async function browserUpload(db: Db, actor: AppUser, fileName: string, bytes: Uint8Array) {
    const { importId, uploadUrl } = await createUpload(db, storage, actor, {
      fileName,
      size: bytes.length,
    });
    const [row] = await db.select().from(imports).where(eq(imports.id, importId));
    stored.push(row.externalId);
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Blob([new Uint8Array(bytes)]),
    });
    return { importId, response, path: row.externalId };
  }

  const committed = Object.entries(fixtureManifest).filter(([name]) => name !== BIG_CSV);

  test.for(committed)("%s uploads and is read", async ([name, info], { db }) => {
    const manager = await member(db, "manager");
    const { importId, response } = await browserUpload(db, manager, name, fixtures[name]);
    expect(response.ok).toBe(true);

    const ready = await finishUpload(db, deps(), manager, importId);
    expect(ready).toMatchObject({
      status: "ready",
      fileName: name,
      kind: name.endsWith(".xlsx") ? "upload_xlsx" : "upload_csv",
      sizeBytes: fixtures[name].length,
      headerRow: info.headerRow,
      totalRows: info.dataRows,
      tab: "tab" in info ? info.tab : null,
    });
    expect(ready.headers.length).toBeGreaterThan(1);
    expect(ready.sampleRows.length).toBe(Math.min(5, info.dataRows));
    // The stored file is byte-for-byte what was sent.
    const back = await storage.read(ready.externalId);
    const chunks: Buffer[] = [];
    for await (const chunk of back) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).equals(fixtures[name])).toBe(true);
  });

  test("a 200 MB file is refused before anything is sent", async ({ db }) => {
    const manager = await member(db, "manager");
    const before = await db.select({ n: count() }).from(imports);
    await expect(
      createUpload(db, storage, manager, { fileName: "huge.csv", size: 200 * 1024 * 1024 }),
    ).rejects.toThrow("That file is 200 MB. The limit is 25 MB");
    await expect(
      createUpload(db, storage, manager, { fileName: "big.xlsx", size: MAX_UPLOAD_BYTES + 1 }),
    ).rejects.toThrow(UserError);
    // Exactly at the limit is fine.
    await createUpload(db, storage, manager, { fileName: "ok.csv", size: MAX_UPLOAD_BYTES });
    const after = await db.select({ n: count() }).from(imports);
    expect(after[0].n - before[0].n).toBe(1);
  });

  test("storage itself refuses a file bigger than the limit, whatever size was claimed", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    // Claims 1 KB, sends 26 MB.
    const { importId, uploadUrl } = await createUpload(db, storage, manager, {
      fileName: "liar.csv",
      size: 1024,
    });
    const tooBig = Buffer.alloc(MAX_UPLOAD_BYTES + 1024 * 1024, "a");
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Blob([new Uint8Array(tooBig)]),
    });
    expect(response.ok).toBe(false);
    await expect(finishUpload(db, deps(), manager, importId)).rejects.toThrow(
      "The file didn't arrive",
    );
  });

  test("an upload URL works once and only for its own path", async ({ db }) => {
    const manager = await member(db, "manager");
    const { response, path } = await browserUpload(db, manager, "clean.csv", fixtures["clean.csv"]);
    expect(response.ok).toBe(true);
    expect(await storage.size(path)).toBe(fixtures["clean.csv"].length);
    expect(await storage.size(`${path}.missing`)).toBeNull();
    // The bucket is private: no reading without the secret key.
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const open = await fetch(`${base}/storage/v1/object/public/imports/${path}`);
    expect(open.ok).toBe(false);
  });
});

describe("upload rules", () => {
  test("only spreadsheets are accepted", async ({ db }) => {
    const manager = await member(db, "manager");
    const { files } = fakeDeps();
    const refuse = (fileName: string, size = 1000) =>
      createUpload(db, files, manager, { fileName, size });

    await expect(refuse("leads.pdf")).rejects.toThrow("Upload an Excel file (.xlsx) or a CSV");
    await expect(refuse("leads.xls")).rejects.toThrow("Old Excel files (.xls) aren't supported");
    await expect(refuse("leads.xlsx.exe")).rejects.toThrow(UserError);
    await expect(refuse("leads")).rejects.toThrow(UserError);
    await expect(refuse("")).rejects.toThrow("Choose a file");
    await expect(refuse("empty.csv", 0)).rejects.toThrow("That file is empty");
  });

  test("a rep can't upload, start or look at imports", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const manager = await member(db, "manager", workspace.id);
    const rep = await member(db, "rep", workspace.id);
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);

    await expect(
      createUpload(db, deps.files, rep, { fileName: "clean.csv", size: 10 }),
    ).rejects.toThrow(ForbiddenError);
    await expect(finishUpload(db, deps, rep, ready.id)).rejects.toThrow(ForbiddenError);
    await expect(
      startImport(db, rep, ready.id, { mapping: ready.columnMapping }, noQueue),
    ).rejects.toThrow(ForbiddenError);
    await expect(getImport(db, rep, ready.id)).rejects.toThrow(ForbiddenError);
    await expect(listImports(db, rep)).rejects.toThrow(ForbiddenError);
    await expect(
      createUpload(db, deps.files, null, { fileName: "a.csv", size: 1 }),
    ).rejects.toThrow(ForbiddenError);
  });

  test("an import can't be reached from another workspace", async ({ db }) => {
    const deps = fakeDeps();
    const owner = await member(db, "admin");
    const outsider = await member(db, "admin");
    const ready = await upload(db, deps, owner, "clean.csv", fixtures["clean.csv"]);

    await expect(getImport(db, outsider, ready.id)).rejects.toThrow("That import doesn't exist");
    await expect(
      startImport(db, outsider, ready.id, { mapping: ready.columnMapping }, noQueue),
    ).rejects.toThrow("That import doesn't exist");
    expect(await listImports(db, outsider)).toEqual([]);
    // Each workspace's files sit under its own folder.
    expect(ready.externalId.startsWith(`${owner.membership!.workspaceId}/`)).toBe(true);
  });

  test("a file that isn't what its name says is refused and removed", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();

    await expect(
      upload(db, deps, manager, "photo.csv", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13])),
    ).rejects.toThrow("That isn't a plain text CSV");
    await expect(
      upload(db, deps, manager, "really-a-csv.xlsx", Buffer.from("Name,Phone\nSara,0300\n")),
    ).rejects.toThrow("isn't a readable Excel workbook");
    await expect(upload(db, deps, manager, "empty.csv", Buffer.from("\n\n"))).rejects.toThrow(
      "This sheet is empty",
    );
    await expect(
      upload(db, deps, manager, "header-only.csv", Buffer.from("Name,Phone\n")),
    ).rejects.toThrow("There are no rows under the header row");

    const rows = await listImports(db, manager);
    expect(rows.map((row) => row.status)).toEqual(["failed", "failed", "failed", "failed"]);
    for (const row of await db.select().from(imports)) {
      if (row.workspaceId === manager.membership!.workspaceId) {
        expect(await deps.files.size(row.externalId)).toBeNull();
      }
    }
  });

  test("finishing before the file has arrived asks for it again", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const { importId } = await createUpload(db, deps.files, manager, {
      fileName: "clean.csv",
      size: 100,
    });
    await expect(finishUpload(db, deps, manager, importId)).rejects.toThrow(
      "The file didn't arrive",
    );
    expect((await getImport(db, manager, importId)).status).toBe("uploading");
  });
});

// ---------------------------------------------------------------------------------------------
// 1.3 Import job
// ---------------------------------------------------------------------------------------------

describe("import job", () => {
  test("the 50k-row fixture imports without timing out", { timeout: 120_000 }, async ({ db }) => {
    const manager = await member(db, "manager");
    const workspaceId = manager.membership!.workspaceId;
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, BIG_CSV, Buffer.from(bigCsv(), "utf8"));
    expect(ready.totalRows).toBe(BIG_CSV_ROWS);

    const queued: string[] = [];
    await startImport(
      db,
      manager,
      ready.id,
      { mapping: ready.columnMapping, defaultCountry: "PK" },
      async (id) => void queued.push(id),
    );
    expect(queued).toEqual([ready.id]);

    const started = Date.now();
    const outcome = await runImport(db, deps, ready.id);
    const seconds = (Date.now() - started) / 1000;
    console.log(`Imported ${BIG_CSV_ROWS} rows in ${seconds.toFixed(1)}s`);

    expect(outcome).toEqual({ status: "done", imported: BIG_CSV_ROWS, skipped: 0, flagged: 0 });
    // Well inside the worker's limits; a job is allowed 15 minutes.
    expect(seconds).toBeLessThan(60);

    const [{ n: leadCount }] = await db
      .select({ n: count() })
      .from(leads)
      .where(eq(leads.workspaceId, workspaceId));
    const [{ n: linkCount }] = await db
      .select({ n: count() })
      .from(leadSourceLinks)
      .where(eq(leadSourceLinks.workspaceId, workspaceId));
    const [{ n: activityCount }] = await db
      .select({ n: count() })
      .from(activities)
      .where(eq(activities.workspaceId, workspaceId));
    expect([leadCount, linkCount, activityCount]).toEqual([
      BIG_CSV_ROWS,
      BIG_CSV_ROWS,
      BIG_CSV_ROWS,
    ]);

    const row = await getImport(db, manager, ready.id);
    expect(row).toMatchObject({
      status: "done",
      processedRows: BIG_CSV_ROWS,
      importedRows: BIG_CSV_ROWS,
      totalRows: BIG_CSV_ROWS,
      error: null,
    });
    expect(row.finishedAt).toBeInstanceOf(Date);
  });

  const everyFixture = Object.entries(fixtureManifest).filter(([name]) => name !== BIG_CSV);

  test.for(everyFixture)("%s imports with the right row count", async ([name, info], { db }) => {
    const manager = await member(db, "manager");
    const { outcome } = await importFile(db, fakeDeps(), manager, name, fixtures[name]);
    expect(outcome.status).toBe("done");
    expect(outcome.imported).toBe(info.dataRows);
    expect(await leadsIn(db, manager.membership!.workspaceId)).toHaveLength(info.dataRows);
  });

  test("leads get their fields, custom fields, source link and an import activity", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    const workspaceId = manager.membership!.workspaceId;
    const deps = fakeDeps();
    const { importId, row } = await importFile(
      db,
      deps,
      manager,
      "clean.csv",
      fixtures["clean.csv"],
    );

    const all = await leadsIn(db, workspaceId);
    const sara = all.find((lead) => lead.name === "Sara Khan")!;
    expect(sara).toMatchObject({
      company: "Indus Textiles",
      phone: "+923001234567",
      email: "sara.khan@example.com",
      status: "New",
      custom: { City: "Lahore" },
      review: {},
      ownerId: null,
      version: 1,
    });
    expect(sara.createdAt).toEqual(deps.clock.now());

    const [source] = await db.select().from(sources).where(eq(sources.id, row.sourceId!));
    expect(source).toMatchObject({
      kind: "upload_csv",
      name: "clean.csv",
      headerRow: 1,
      columnMapping: {
        Name: "name",
        Company: "company",
        Phone: "phone",
        Email: "email",
        Status: "status",
        City: "custom:City",
      },
    });
    const [link] = await db
      .select()
      .from(leadSourceLinks)
      .where(eq(leadSourceLinks.leadId, sara.id));
    expect(link).toMatchObject({ sourceId: source.id, rowNumber: 2 });
    expect(link.rowHash).toMatch(/^[0-9a-f]{40}$/);
    const history = await db.select().from(activities).where(eq(activities.leadId, sara.id));
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      type: "import",
      actorId: null,
      data: { sourceId: source.id, importId, row: 2 },
    });
  });

  test("messy phones are cleaned or flagged for review, never guessed", async ({ db }) => {
    const manager = await member(db, "manager");
    const { outcome } = await importFile(
      db,
      fakeDeps(),
      manager,
      "messy-phones.csv",
      fixtures["messy-phones.csv"],
    );
    expect(outcome).toEqual({ status: "done", imported: 20, skipped: 0, flagged: 6 });

    const all = await leadsIn(db, manager.membership!.workspaceId);
    for (const lead of all) {
      // The fixture's Expected column came through as a custom field.
      const expected = (lead.custom as Record<string, string>).Expected;
      if (expected === "FLAG") {
        expect(lead.phone, lead.name!).toBeNull();
        expect(lead.review.phone?.raw, lead.name!).toBeTruthy();
        expect(lead.review.phone?.problem, lead.name!).toBeTruthy();
      } else {
        expect(lead.phone, lead.name!).toBe(expected);
        expect(lead.review, lead.name!).toEqual({});
      }
    }
    const usLocal = all.find((lead) => lead.name === "US local")!;
    expect(usLocal.custom).toMatchObject({ Country: "US" });
    const words = all.find((lead) => lead.name === "Words")!;
    expect(words.review.phone).toEqual({ raw: "call after 5pm", problem: "Not a phone number" });
  });

  test("without a default country, local numbers are flagged and international ones kept", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    const csv = "Name,Phone\nLocal,0300 1234567\nInternational,+92 300 1234567\n";
    const { outcome } = await importFile(db, fakeDeps(), manager, "x.csv", Buffer.from(csv), null);
    expect(outcome).toMatchObject({ imported: 2, flagged: 1 });
  });

  test("the first import's country becomes the workspace default", async ({ db }) => {
    const manager = await member(db, "manager");
    const workspaceId = manager.membership!.workspaceId;
    const deps = fakeDeps();
    await importFile(db, deps, manager, "clean.csv", fixtures["clean.csv"], "Pakistan");
    await importFile(db, deps, manager, "clean.csv", fixtures["clean.csv"], "US");
    const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    expect(workspace.defaultCountry).toBe("PK");

    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    await expect(
      startImport(
        db,
        manager,
        ready.id,
        { mapping: ready.columnMapping, defaultCountry: "Narnia" },
        noQueue,
      ),
    ).rejects.toThrow("Pick a default country");
  });

  test("progress is saved batch by batch, and a retry carries on without importing rows twice", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    const workspaceId = manager.membership!.workspaceId;
    const deps = fakeDeps();
    const bytes = Buffer.from(bigCsv(200), "utf8");
    const ready = await upload(db, deps, manager, "two-hundred.csv", bytes);
    await startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue);

    // The download breaks halfway through the first attempt.
    const flaky: FileStore = {
      createUploadUrl: (path) => deps.files.createUploadUrl(path),
      put: (path, data) => deps.files.put(path, data),
      size: (path) => deps.files.size(path),
      remove: (path) => deps.files.remove(path),
      read: async () =>
        Readable.from(
          (async function* () {
            yield bytes.subarray(0, Math.floor(bytes.length / 2));
            // The first half is read and saved before the connection drops.
            await new Promise((resolve) => setTimeout(resolve, 300));
            throw new Error("connection reset");
          })(),
          { objectMode: false },
        ),
    };
    await expect(
      runImport(db, { ...deps, files: flaky }, ready.id, { batchSize: 5 }),
    ).rejects.toThrow("connection reset");

    const partway = await getImport(db, manager, ready.id);
    expect(partway.status).toBe("running");
    expect(partway.processedRows).toBeGreaterThan(0);
    expect(partway.processedRows).toBeLessThan(200);
    expect(partway.processedRows % 5).toBe(0);
    expect(await leadsIn(db, workspaceId)).toHaveLength(partway.processedRows);

    const outcome = await runImport(db, deps, ready.id, { batchSize: 5 });
    expect(outcome).toEqual({ status: "done", imported: 200, skipped: 0, flagged: 0 });
    const all = await leadsIn(db, workspaceId);
    expect(all).toHaveLength(200);
    expect(new Set(all.map((lead) => lead.email)).size).toBe(200);

    // Running a finished import again does nothing.
    await runImport(db, deps, ready.id);
    expect(await leadsIn(db, workspaceId)).toHaveLength(200);
  });

  test("an import whose file has gone fails with a message, not a crash", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    await startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue);
    await deps.files.remove(ready.externalId);

    const outcome = await runImport(db, deps, ready.id);
    expect(outcome.status).toBe("failed");
    expect(await getImport(db, manager, ready.id)).toMatchObject({
      status: "failed",
      error: "The uploaded file is no longer in storage. Upload it again.",
    });
  });

  test("if the queue is down, the import is marked failed instead of hanging", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    await expect(
      startImport(db, manager, ready.id, { mapping: ready.columnMapping }, async () => {
        throw new Error("queue down");
      }),
    ).rejects.toThrow("queue down");
    expect((await getImport(db, manager, ready.id)).status).toBe("failed");
  });

  test("an import can't be started twice or run before it is started", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    await expect(runImport(db, deps, ready.id)).rejects.toThrow("is ready, not queued");
    await startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue);
    await expect(
      startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue),
    ).rejects.toThrow("already started");
  });
});

// ---------------------------------------------------------------------------------------------
// 1.5 Mapping (the wizard itself is covered end to end in e2e/import.spec.ts)
// ---------------------------------------------------------------------------------------------

describe("column mapping", () => {
  test("a skipped column is left out, a renamed one is kept under the new name", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    const mapping = { ...ready.columnMapping, City: "custom:Town", Company: SKIP };
    await startImport(db, manager, ready.id, { mapping }, noQueue);
    await runImport(db, deps, ready.id);

    const [sara] = (await leadsIn(db, manager.membership!.workspaceId)).filter(
      (lead) => lead.name === "Sara Khan",
    );
    expect(sara.company).toBeNull();
    expect(sara.custom).toEqual({ Town: "Lahore" });
  });

  test("importing the same columns again starts from the mapping used last time", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const first = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    expect(first.columnMapping.City).toBe("custom:City");
    const mapping = { ...first.columnMapping, City: "custom:Town", Status: SKIP };
    await startImport(db, manager, first.id, { mapping }, noQueue);

    const again = await upload(db, deps, manager, "clean-v2.csv", fixtures["clean.csv"]);
    expect(again.columnMapping).toEqual(mapping);

    // Another workspace starts from the plain guess.
    const other = await upload(
      db,
      deps,
      await member(db, "manager"),
      "c.csv",
      fixtures["clean.csv"],
    );
    expect(other.columnMapping.City).toBe("custom:City");
  });

  test("a mapping that can't make leads is refused", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "clean.csv", fixtures["clean.csv"]);
    const start = (mapping: Record<string, string>) =>
      startImport(db, manager, ready.id, { mapping }, noQueue);

    await expect(start({ ...ready.columnMapping, Company: "name" })).rejects.toThrow(
      '"Name" and "Company" are both mapped to Name',
    );
    await expect(start({ City: "custom:City" })).rejects.toThrow(
      "Map at least one column to a name, company, phone or email",
    );
    await expect(start({ ...ready.columnMapping, City: "owner_id" })).rejects.toThrow(
      "isn't a field",
    );
    await expect(start({ ...ready.columnMapping, City: "custom: " })).rejects.toThrow(
      "Give the custom field",
    );
    expect((await getImport(db, manager, ready.id)).status).toBe("ready");
  });

  test("picking another tab or header row re-reads the workbook", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = fakeDeps();
    const ready = await upload(db, deps, manager, "multi-tab.xlsx", fixtures["multi-tab.xlsx"]);
    expect(ready).toMatchObject({ tab: "Leads", tabs: ["Summary", "Leads", "Old leads"] });

    const old = await setSheetOptions(db, deps, manager, ready.id, { tab: "Old leads" });
    expect(old).toMatchObject({ tab: "Old leads", headerRow: 3, totalRows: 3 });
    expect(old.headers).toEqual(["Name", "Phone"]);
    expect(old.columnMapping).toEqual({ Name: "name", Phone: "phone" });

    await expect(setSheetOptions(db, deps, manager, ready.id, { tab: "Nope" })).rejects.toThrow(
      'There is no tab called "Nope"',
    );
    await expect(setSheetOptions(db, deps, manager, ready.id, { headerRow: 2 })).rejects.toThrow(
      "Row 2 is empty",
    );

    await startImport(db, manager, ready.id, { mapping: old.columnMapping }, noQueue);
    const outcome = await runImport(db, deps, ready.id);
    expect(outcome.imported).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------
// 1.7 Google Sheets, read through SheetProvider (the fake)
// ---------------------------------------------------------------------------------------------

describe("import from a live sheet (fake SheetProvider)", () => {
  const LINK = "https://docs.google.com/spreadsheets/d/demo_Sheet-123/edit#gid=0";

  function withSheet() {
    const deps = fakeDeps();
    deps.sheet.createSheet("demo_Sheet-123", demoSheet());
    return deps;
  }

  test("a sheet link becomes an import, which creates leads linked to the sheet", async ({
    db,
  }) => {
    const manager = await member(db, "manager");
    const workspaceId = manager.membership!.workspaceId;
    const deps = withSheet();

    const ready: Import = await connectSheet(db, deps, manager, { link: LINK });
    expect(ready).toMatchObject({
      kind: "google_sheet",
      externalId: "demo_Sheet-123",
      status: "ready",
      tab: "Leads",
      tabs: ["Leads", "Archive"],
      headerRow: 1,
      totalRows: 8,
      fileName: "Google Sheet · Leads",
    });
    expect(ready.columnMapping).toMatchObject({ Name: "name", Phone: "phone", Email: "email" });

    await startImport(
      db,
      manager,
      ready.id,
      { mapping: ready.columnMapping, defaultCountry: "PK" },
      noQueue,
    );
    const outcome = await runImport(db, deps, ready.id);
    // Two rows of the demo sheet are bad on purpose: a short phone and a broken email.
    expect(outcome).toEqual({ status: "done", imported: 8, skipped: 0, flagged: 2 });

    const all = await leadsIn(db, workspaceId);
    expect(all.find((lead) => lead.name === "Rabia Anwar")).toMatchObject({
      phone: "+923005550101",
      email: "rabia.anwar@example.com",
      custom: { City: "Lahore" },
    });
    expect(all.find((lead) => lead.name === "Tariq Mehmood")?.email).toBe("tariq@example.com");

    const [source] = await db.select().from(sources).where(eq(sources.workspaceId, workspaceId));
    expect(source).toMatchObject({
      kind: "google_sheet",
      externalId: "demo_Sheet-123",
      tab: "Leads",
      headerRow: 1,
    });
    expect(source.lastSyncedAt).toEqual(deps.clock.now());
    // Reading never writes to the sheet.
    expect(deps.sheet.writes).toEqual([]);
  });

  test("rows added to the sheet before the import runs are picked up", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = withSheet();
    const ready = await connectSheet(db, deps, manager, { link: "demo_Sheet-123" });
    await startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue);
    deps.sheet.insertRow("demo_Sheet-123", "Leads", 1, ["New Person", "", "+923005550999"]);

    const outcome = await runImport(db, deps, ready.id);
    expect(outcome.imported).toBe(9);
  });

  test("another tab can be picked", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = withSheet();
    const ready = await connectSheet(db, deps, manager, { link: LINK });
    const archive = await setSheetOptions(db, deps, manager, ready.id, { tab: "Archive" });
    expect(archive).toMatchObject({ tab: "Archive", totalRows: 1, headers: ["Name", "Phone"] });
  });

  test("a bad link, a missing sheet and a rep are all turned away", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const manager = await member(db, "manager", workspace.id);
    const rep = await member(db, "rep", workspace.id);
    const deps = withSheet();

    await expect(connectSheet(db, deps, manager, { link: "not a link!" })).rejects.toThrow(
      "Paste the link to a Google Sheet",
    );
    await expect(
      connectSheet(db, deps, manager, {
        link: "https://docs.google.com/spreadsheets/d/some-other-sheet/edit",
      }),
    ).rejects.toThrow("That sheet wasn't found");
    await expect(connectSheet(db, deps, rep, { link: LINK })).rejects.toThrow(ForbiddenError);
    expect(await listImports(db, manager)).toEqual([]);
  });

  test("an import fails cleanly when the sheet is deleted before it runs", async ({ db }) => {
    const manager = await member(db, "manager");
    const deps = withSheet();
    const ready = await connectSheet(db, deps, manager, { link: LINK });
    await startImport(db, manager, ready.id, { mapping: ready.columnMapping }, noQueue);
    deps.sheet.createSheet("demo_Sheet-123", {});

    const outcome = await runImport(db, deps, ready.id);
    expect(outcome.status).toBe("failed");
    expect((await getImport(db, manager, ready.id)).error).toBe('There is no tab called "Leads".');
  });
});
