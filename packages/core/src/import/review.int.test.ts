import { createWorkspaceDefaults } from "@leadline/db";
import { createWorkspaceWithUser, readFixture } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { expect } from "vitest";
import { MemoryFileStore } from "../providers/file-store.ts";
import { findMember } from "../workspaces/membership.ts";
import { uploadImport } from "./imports.ts";
import { importMappingSuggestion, saveImportMapping } from "./mapping.ts";
import { listImportRows } from "./review.ts";
import { checkImport } from "./run.ts";

test("a checked import's rows come in pages, all or one kind (task 4.7)", async ({ db }) => {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  const store = new MemoryFileStore();
  const sheet = await uploadImport(
    db,
    admin,
    { fileName: "messy-leads.csv" },
    readFixture("messy-leads.csv"),
    store,
  );
  const { mapping } = await importMappingSuggestion(db, admin, { id: sheet.id });
  await saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping });
  const checked = await checkImport(db, admin, { id: sheet.id }, store);
  expect(checked.counts).toEqual({ new: 110, update: 0, skip: 10, error: 0 });

  const first = await listImportRows(db, admin, { id: sheet.id, limit: 50 });
  expect(first.rows).toHaveLength(50);
  expect(first.rows[0]).toMatchObject({ action: "new", values: { firstName: "Nikita" } });
  const second = await listImportRows(db, admin, {
    id: sheet.id,
    limit: 50,
    cursor: first.nextCursor,
  });
  const third = await listImportRows(db, admin, {
    id: sheet.id,
    limit: 50,
    cursor: second.nextCursor,
  });
  expect(third).toMatchObject({ nextCursor: null });
  const numbers = [...first.rows, ...second.rows, ...third.rows].map((r) => r.rowNumber);
  expect(numbers).toHaveLength(120);
  expect(new Set(numbers).size).toBe(120);

  const skipped = await listImportRows(db, admin, { id: sheet.id, action: "skip" });
  expect(skipped.rows).toHaveLength(10);
  expect(skipped.rows.every((r) => r.note?.startsWith("The same person as row"))).toBe(true);
});
