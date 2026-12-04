import "server-only";
import {
  cancelTask,
  completeTask,
  createTask,
  listRecordTasks,
  listTasks,
  reopenTask,
  rescheduleTask,
} from "@leadline/core";
import {
  recordTasksQuery,
  taskById,
  taskCreate,
  taskList,
  taskReschedule,
} from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

const manage = { permission: "tasks.manage" } as const;

/** Tasks and callbacks: the Due today / Overdue / Upcoming views and per-record lists. */
export const tasksRouter = router({
  list: procedure
    .meta({ permission: "records.read" })
    .input(taskList)
    .query(({ ctx, input }) => listTasks(ctx.db, ctx.member, input)),
  forRecord: procedure
    .meta({ permission: "records.read" })
    .input(recordTasksQuery)
    .query(({ ctx, input }) => listRecordTasks(ctx.db, ctx.member, input)),
  create: procedure
    .meta(manage)
    .input(taskCreate)
    .mutation(({ ctx, input }) => createTask(ctx.db, ctx.member, input)),
  complete: procedure
    .meta(manage)
    .input(taskById)
    .mutation(({ ctx, input }) => completeTask(ctx.db, ctx.member, input)),
  cancel: procedure
    .meta(manage)
    .input(taskById)
    .mutation(({ ctx, input }) => cancelTask(ctx.db, ctx.member, input)),
  reopen: procedure
    .meta(manage)
    .input(taskById)
    .mutation(({ ctx, input }) => reopenTask(ctx.db, ctx.member, input)),
  reschedule: procedure
    .meta(manage)
    .input(taskReschedule)
    .mutation(({ ctx, input }) => rescheduleTask(ctx.db, ctx.member, input)),
});
