import "server-only";
import { createRecord, listFilterOptions, listRecords, updateRecord } from "@leadline/core";
import { listOptionsInput, listQuery, recordCreate, recordUpdate } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

export const recordsRouter = router({
  /** One page of a list view (infinite query: pass back `nextCursor` as `cursor`). */
  list: procedure
    .meta({ permission: "records.read" })
    .input(listQuery)
    .query(({ ctx, input }) => listRecords(ctx.db, ctx.member, input)),
  listOptions: procedure
    .meta({ permission: "records.read" })
    .input(listOptionsInput)
    .query(({ ctx, input }) => listFilterOptions(ctx.db, ctx.member, input)),
  /** Creates a contact, company, lead, deal or case; returns its id and name. */
  create: procedure
    .meta({ permission: "records.create" })
    .input(recordCreate)
    .mutation(({ ctx, input }) => createRecord(ctx.db, ctx.member, input)),
  /** Updates the fields sent (plus `id` and an optional `version` check). */
  update: procedure
    .meta({ permission: "records.update" })
    .input(recordUpdate)
    .mutation(({ ctx, input }) => updateRecord(ctx.db, ctx.member, input)),
});
