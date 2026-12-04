import "server-only";
import { listTimeline, logActivity } from "@leadline/core";
import { activityInput, timelineQuery } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** A record's timeline, and logging calls, emails, messages, meetings and notes on it. */
export const timelineRouter = router({
  list: procedure
    .meta({ permission: "records.read" })
    .input(timelineQuery)
    .query(({ ctx, input }) => listTimeline(ctx.db, ctx.member, input)),
  log: procedure
    .meta({ permission: "activities.log" })
    .input(activityInput)
    .mutation(({ ctx, input }) => logActivity(ctx.db, ctx.member, input)),
});
