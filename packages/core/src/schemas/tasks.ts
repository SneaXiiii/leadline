import { z } from "zod";
import { LIST_TYPES } from "./lists.ts";

export const TASK_KINDS = ["task", "callback"] as const;
export const TASK_VIEWS = ["today", "overdue", "upcoming"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

/** A wall-clock time as a datetime-local input gives it: "2026-12-05T15:30". */
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { error: "Choose a date and time." });

const record = z.object({ type: z.enum(LIST_TYPES), id: z.uuid({ error: "Choose a record." }) });

/**
 * A task or a callback. `due` is read in the contact's timezone for callbacks and the
 * workspace's otherwise; a callback is a slot of `durationMinutes` with a contact.
 */
export const taskCreate = z.object({
  kind: z.enum(TASK_KINDS).default("task"),
  title: z
    .string()
    .trim()
    .min(1, { error: "Say what needs doing." })
    .max(200, { error: "Keep the title under 200 characters." }),
  notes: z.string().trim().max(5000, { error: "Keep notes under 5000 characters." }).default(""),
  due: localDateTime,
  durationMinutes: z
    .number()
    .int()
    .min(5, { error: "Callbacks are at least 5 minutes." })
    .max(240, { error: "Callbacks are at most 4 hours." })
    .default(15),
  /** The record it's about; a callback needs one with a contact. */
  record: record.optional(),
  /** Who does it; the person creating it if left out. */
  assignedTo: z.uuid().optional(),
});
export type TaskCreateInput = z.input<typeof taskCreate>;

export const taskReschedule = z.object({
  id: z.uuid(),
  due: localDateTime,
  durationMinutes: z.number().int().min(5).max(240).optional(),
});

export const taskById = z.object({ id: z.uuid() });

export const taskList = z.object({
  view: z.enum(TASK_VIEWS),
  /** Only mine (default), or everyone's. */
  mine: z.boolean().default(true),
  /** Only tasks or only callbacks; both if left out. */
  kind: z.enum(TASK_KINDS).optional(),
});

/** Open tasks and callbacks about one record, soonest first. */
export const recordTasksQuery = z.object({ record });
