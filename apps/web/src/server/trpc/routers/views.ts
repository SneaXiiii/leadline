import "server-only";
import { deleteView, listSavedViews, saveView } from "@leadline/core";
import { viewDelete, viewListInput, viewSave } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** The signed-in person's saved list views. */
export const viewsRouter = router({
  list: procedure
    .meta({ permission: "views.manage" })
    .input(viewListInput)
    .query(({ ctx, input }) => listSavedViews(ctx.db, ctx.member, input)),
  save: procedure
    .meta({ permission: "views.manage" })
    .input(viewSave)
    .mutation(({ ctx, input }) => saveView(ctx.db, ctx.member, input)),
  delete: procedure
    .meta({ permission: "views.manage" })
    .input(viewDelete)
    .mutation(({ ctx, input }) => deleteView(ctx.db, ctx.member, input)),
});
