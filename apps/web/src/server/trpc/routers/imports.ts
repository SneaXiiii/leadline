import "server-only";
import {
  chooseImportTab,
  fetchHttpClient,
  getImport,
  importGoogleSheet,
  importMappingSuggestion,
  saveImportMapping,
} from "@leadline/core";
import {
  importById,
  importFromLink,
  importMappingSave,
  importMappingSuggest,
  importTab,
} from "@leadline/core/schemas";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { procedure, router } from "../init.ts";

/**
 * Imports: from a Google Sheet link (uploads go through POST /api/imports), reading one, and the
 * mapping step (tab, target and columns).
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
});
