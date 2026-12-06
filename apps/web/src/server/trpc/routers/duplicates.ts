import "server-only";
import { findDuplicates, mergeRecords } from "@leadline/core";
import { duplicatesQuery, mergeInput } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** Duplicate contacts and leads, and merging two of them (task 4.9). */
export const duplicatesRouter = router({
  find: procedure
    .meta({ permission: "records.merge" })
    .input(duplicatesQuery)
    .query(({ ctx, input }) => findDuplicates(ctx.db, ctx.member, input)),
  merge: procedure
    .meta({ permission: "records.merge" })
    .input(mergeInput)
    .mutation(({ ctx, input }) => mergeRecords(ctx.db, ctx.member, input)),
});
