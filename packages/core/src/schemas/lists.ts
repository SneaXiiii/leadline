import { z } from "zod";

export const LIST_TYPES = ["contact", "account", "lead", "deal", "case"] as const;
export type ListType = (typeof LIST_TYPES)[number];

/** One page of a list view: search, filters and sort are all applied on the server. */
export const listQuery = z.object({
  type: z.enum(LIST_TYPES),
  q: z.string().trim().max(200).optional(),
  /** Filter key -> accepted values (OR within a key, AND across keys). */
  filters: z.record(z.string().max(80), z.array(z.string().max(100)).max(100)).optional(),
  sort: z.object({ field: z.string().max(40), dir: z.enum(["asc", "desc"]) }).optional(),
  /** Opaque cursor from the previous page. */
  cursor: z.string().max(1000).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export type ListQuery = z.infer<typeof listQuery>;

export const listOptionsInput = z.object({ type: z.enum(LIST_TYPES) });

export const EXPORT_FORMATS = ["csv", "xlsx"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Export a list view (task 4.9): the same search, filters and sort, with the chosen columns. */
export const exportQuery = listQuery.omit({ cursor: true, limit: true }).extend({
  format: z.enum(EXPORT_FORMATS),
  /** Column ids, in order: the list's own (e.g. "email") and custom fields ("cf.<key>"). */
  columns: z.array(z.string().max(80)).min(1, { error: "Choose at least one column." }).max(60),
});
export type ExportQueryInput = z.input<typeof exportQuery>;

/** Give every record a list view shows (its search and filters) to one person (task 5.1). */
export const assignQuery = listQuery.omit({ cursor: true, limit: true, sort: true }).extend({
  ownerId: z.uuid({ error: "Choose who to assign them to." }),
});
