import "server-only";
import {
  checkImport,
  chooseImportTab,
  fetchHttpClient,
  getImport,
  importGoogleSheet,
  importMappingSuggestion,
  listImportRows,
  runImport,
  saveImportMapping,
} from "@leadline/core";
import {
  importById,
  importFromLink,
  importMappingSave,
  importMappingSuggest,
  importRowsQuery,
  importTab,
} from "@leadline/core/schemas";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { procedure, router } from "../init.ts";

/**
 * Imports: from a Google Sheet link (uploads go through POST /api/imports), reading one, and the
 * mapping step (tab, target and columns), the review of the checked rows, and running it.
 */
export const importsRouter = router({
  fromGoogleSheet: procedure
    .meta({ permission: "imports.manage" })
    .input(importFromLink)
    .mutation(({ ctx, input }) =>
      importGoogleSheet(ctx.db, ctx.member, input, {
        files: supabaseFileStore("imports"),
        http: fetchHttpClient,
      }),
    ),
  get: procedure
    .meta({ permission: "records.read" })
    .input(importById)
    .query(({ ctx, input }) => getImport(ctx.db, ctx.member, input)),
  chooseTab: procedure
    .meta({ permission: "imports.manage" })
    .input(importTab)
    .mutation(({ ctx, input }) =>
      chooseImportTab(ctx.db, ctx.member, input, supabaseFileStore("imports")),
    ),
  suggestMapping: procedure
    .meta({ permission: "imports.manage" })
    .input(importMappingSuggest)
    .query(({ ctx, input }) => importMappingSuggestion(ctx.db, ctx.member, input)),
  saveMapping: procedure
    .meta({ permission: "imports.manage" })
    .input(importMappingSave)
    .mutation(({ ctx, input }) => saveImportMapping(ctx.db, ctx.member, input)),
  check: procedure
    .meta({ permission: "imports.manage" })
    .input(importById)
    .mutation(({ ctx, input }) =>
      checkImport(ctx.db, ctx.member, input, supabaseFileStore("imports")),
    ),
  rows: procedure
    .meta({ permission: "imports.manage" })
    .input(importRowsQuery)
    .query(({ ctx, input }) => listImportRows(ctx.db, ctx.member, input)),
  run: procedure
    .meta({ permission: "imports.manage" })
    .input(importById)
    .mutation(({ ctx, input }) => runImport(ctx.db, ctx.member, input)),
});
