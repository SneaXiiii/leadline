import { createWorkspaceDefaults, schema } from "@leadline/db";
import { createWorkspaceWithUser, readFixture } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq, isNull } from "drizzle-orm";
import { expect } from "vitest";
import { MemoryFileStore } from "../providers/file-store.ts";
import { findMember } from "../workspaces/membership.ts";
import { uploadImport } from "./imports.ts";
import { importMappingSuggestion, saveImportMapping } from "./mapping.ts";
import { checkImport, runImport } from "./run.ts";

const FIVE_MINUTES = 5 * 60 * 1000;

// Task 4.8: 50,000 rows, from upload to the last lead saved, in under 5 minutes locally.
// Run with `pnpm test:speed` (not part of `pnpm check`).
test(
  "50,000 rows import in under 5 minutes",
  async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const admin = await findMember(db, user.id);
    if (!admin) throw new Error("no member");
    const store = new MemoryFileStore();

    const started = performance.now();
    const sheet = await uploadImport(
      db,
      admin,
      { fileName: "leads-50k.csv" },
      readFixture("leads-50k.csv"),
      store,
    );
    const { mapping } = await importMappingSuggestion(db, admin, { id: sheet.id });
    await saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping });
    const checked = await checkImport(db, admin, { id: sheet.id }, store);
    expect(checked.counts).toEqual({ new: 50_000, update: 0, skip: 0, error: 0 });
    const done = await runImport(db, admin, { id: sheet.id });
    const seconds = (performance.now() - started) / 1000;

    expect(done).toMatchObject({ status: "done", processedRows: 50_000 });
    expect(
      await db.$count(
        schema.leads,
        and(eq(schema.leads.workspaceId, workspaceId), isNull(schema.leads.archivedAt)),
      ),
    ).toBe(50_000);
    expect(seconds * 1000).toBeLessThan(FIVE_MINUTES);
    process.stdout.write(`50,000 rows imported in ${seconds.toFixed(1)} s\n`);
  },
  FIVE_MINUTES + 60_000,
);
