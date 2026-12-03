import "server-only";
import { createCallerFactory, router } from "./init.ts";
import { membersRouter } from "./routers/members.ts";
import { recordsRouter } from "./routers/records.ts";

export const appRouter = router({
  members: membersRouter,
  records: recordsRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
