import "server-only";
import { createCallerFactory, router } from "./init.ts";
import { membersRouter } from "./routers/members.ts";

export const appRouter = router({
  members: membersRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
