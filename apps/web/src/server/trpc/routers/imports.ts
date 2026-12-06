import "server-only";
import { fetchHttpClient, getImport, importGoogleSheet } from "@leadline/core";
import { importById, importFromLink } from "@leadline/core/schemas";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { procedure, router } from "../init.ts";

/** Imports: from a Google Sheet link (uploads go through POST /api/imports), and reading one. */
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
});
