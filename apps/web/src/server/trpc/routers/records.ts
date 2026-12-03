import "server-only";
import { listFilterOptions, listRecords } from "@leadline/core";
import { listOptionsInput, listQuery } from "@leadline/core/schemas";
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
});
