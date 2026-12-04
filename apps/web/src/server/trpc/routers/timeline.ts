import "server-only";
import { getTranscript, listTimeline, logActivity } from "@leadline/core";
import { activityInput, timelineQuery } from "@leadline/core/schemas";
import { z } from "zod";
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
  /** A call's transcript text, read when someone opens it. */
  transcript: procedure
    .meta({ permission: "records.read" })
    .input(z.object({ id: z.uuid() }))
    .query(({ ctx, input }) => getTranscript(ctx.db, ctx.member, input)),
});
