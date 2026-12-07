import "server-only";
import { recordHistory, undoChange } from "@leadline/core";
import { recordRef, undoInput } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** A record's history, and undo for one of its field changes (task 5.7). */
export const historyRouter = router({
  list: procedure
    .meta({ permission: "records.read" })
    .input(recordRef)
    .query(({ ctx, input }) => recordHistory(ctx.db, ctx.member, input)),
  undo: procedure
    .meta({ permission: "records.update" })
    .input(undoInput)
    .mutation(({ ctx, input }) => undoChange(ctx.db, ctx.member, input)),
});
