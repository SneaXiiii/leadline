import { z } from "zod";
import { LIST_TYPES } from "./lists.ts";

export const VIEW_NAME_MAX = 80;

export const viewListInput = z.object({ type: z.enum(LIST_TYPES) });

/** Save the current state of a list under a name. `query` is the list's URL query string. */
export const viewSave = z.object({
  type: z.enum(LIST_TYPES),
  name: z
    .string()
    .trim()
    .min(1, "Give the view a name.")
    .max(VIEW_NAME_MAX, `Keep the name under ${String(VIEW_NAME_MAX)} characters.`),
  query: z.string().max(2000, "This view has too many filters to save."),
});
export type ViewSave = z.infer<typeof viewSave>;

export const viewDelete = z.object({ id: z.uuid() });
