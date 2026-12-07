import "server-only";
import { createCallerFactory, router } from "./init.ts";
import { duplicatesRouter } from "./routers/duplicates.ts";
import { fieldsRouter } from "./routers/fields.ts";
import { historyRouter } from "./routers/history.ts";
import { homeRouter } from "./routers/home.ts";
import { importsRouter } from "./routers/imports.ts";
import { membersRouter } from "./routers/members.ts";
import { queueRouter } from "./routers/queue.ts";
import { recordsRouter } from "./routers/records.ts";
import { searchRouter } from "./routers/search.ts";
import { settingsRouter } from "./routers/settings.ts";
import { tasksRouter } from "./routers/tasks.ts";
import { timelineRouter } from "./routers/timeline.ts";
import { viewsRouter } from "./routers/views.ts";

export const appRouter = router({
  duplicates: duplicatesRouter,
  fields: fieldsRouter,
  history: historyRouter,
  home: homeRouter,
  imports: importsRouter,
  members: membersRouter,
  queue: queueRouter,
  records: recordsRouter,
  search: searchRouter,
  settings: settingsRouter,
  tasks: tasksRouter,
  timeline: timelineRouter,
  views: viewsRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
