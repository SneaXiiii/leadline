import "server-only";
import {
  addSetting,
  archivePipeline,
  archiveSetting,
  createPipeline,
  getWorkflowSettings,
  moveSetting,
  renamePipeline,
  updateSetting,
} from "@leadline/core";
import {
  pipelineArchive,
  pipelineCreate,
  pipelineRename,
  settingAdd,
  settingArchive,
  settingMove,
  settingUpdate,
} from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

const admin = { permission: "settings.manage" } as const;

/** Pipelines, stages, case statuses and priorities: everyone reads them; admins edit them. */
export const settingsRouter = router({
  workflow: procedure
    .meta({ permission: "records.read" })
    .query(({ ctx }) => getWorkflowSettings(ctx.db, ctx.member)),
  add: procedure
    .meta(admin)
    .input(settingAdd)
    .mutation(({ ctx, input }) => addSetting(ctx.db, ctx.member, input)),
  update: procedure
    .meta(admin)
    .input(settingUpdate)
    .mutation(({ ctx, input }) => updateSetting(ctx.db, ctx.member, input)),
  move: procedure
    .meta(admin)
    .input(settingMove)
    .mutation(({ ctx, input }) => moveSetting(ctx.db, ctx.member, input)),
  archive: procedure
    .meta(admin)
    .input(settingArchive)
    .mutation(({ ctx, input }) => archiveSetting(ctx.db, ctx.member, input)),
  createPipeline: procedure
    .meta(admin)
    .input(pipelineCreate)
    .mutation(({ ctx, input }) => createPipeline(ctx.db, ctx.member, input)),
  renamePipeline: procedure
    .meta(admin)
    .input(pipelineRename)
    .mutation(({ ctx, input }) => renamePipeline(ctx.db, ctx.member, input)),
  archivePipeline: procedure
    .meta(admin)
    .input(pipelineArchive)
    .mutation(({ ctx, input }) => archivePipeline(ctx.db, ctx.member, input)),
});
