import "server-only";
import { searchEverything } from "@leadline/core";
import { searchQuery } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** One search box across contacts, companies, leads, the timeline and call transcripts. */
export const searchRouter = router({
  all: procedure
    .meta({ permission: "records.read" })
    .input(searchQuery)
    .query(({ ctx, input }) => searchEverything(ctx.db, ctx.member, input)),
});
