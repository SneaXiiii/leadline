import "server-only";
import { getDashboard, noteRecordView } from "@leadline/core";
import { recordRef } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** The home dashboard, and noting which records a person opens for "Recently viewed". */
export const homeRouter = router({
  dashboard: procedure
    .meta({ permission: "records.read" })
    .query(({ ctx }) => getDashboard(ctx.db, ctx.member)),
  viewed: procedure
    .meta({ permission: "records.read" })
    .input(recordRef)
    .mutation(({ ctx, input }) => noteRecordView(ctx.db, ctx.member, input)),
});
