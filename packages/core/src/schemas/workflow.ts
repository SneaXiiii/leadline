import { z } from "zod";

// Task 2.10: the lists admins edit. Deal stages belong to a pipeline; case statuses and
// priorities belong to the workspace. Nothing is deleted: removing archives it, and records
// that use it stay readable.

export const SETTING_LISTS = ["stage", "case_status", "case_priority"] as const;
export type SettingList = (typeof SETTING_LISTS)[number];

export const STAGE_KINDS = ["open", "won", "lost"] as const;
export const STATUS_KINDS = ["open", "closed"] as const;

const name = z
  .string()
  .trim()
  .min(1, { error: "Enter a name." })
  .max(60, { error: "Keep the name under 60 characters." });
const id = z.uuid();
const probability = z
  .number()
  .int()
  .min(0, { error: "Use 0 to 100." })
  .max(100, { error: "Use 0 to 100." });

export const settingAdd = z.discriminatedUnion("list", [
  z.object({
    list: z.literal("stage"),
    pipelineId: id,
    name,
    kind: z.enum(STAGE_KINDS).default("open"),
    probability: probability.default(0),
  }),
  z.object({ list: z.literal("case_status"), name, kind: z.enum(STATUS_KINDS).default("open") }),
  z.object({ list: z.literal("case_priority"), name }),
]);
export type SettingAdd = z.input<typeof settingAdd>;

export const settingUpdate = z.object({
  list: z.enum(SETTING_LISTS),
  id,
  name: name.optional(),
  /** A stage's open/won/lost, or a status's open/closed. */
  kind: z.enum(["open", "won", "lost", "closed"]).optional(),
  probability: probability.optional(),
});
export type SettingUpdate = z.input<typeof settingUpdate>;

export const settingMove = z.object({
  list: z.enum(SETTING_LISTS),
  id,
  direction: z.enum(["up", "down"]),
});
export const settingArchive = z.object({ list: z.enum(SETTING_LISTS), id });

export const pipelineCreate = z.object({ name });
export const pipelineRename = z.object({ id, name });
export const pipelineArchive = z.object({ id });
