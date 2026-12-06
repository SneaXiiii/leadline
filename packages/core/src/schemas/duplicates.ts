import { z } from "zod";

/** Duplicates are looked for among contacts and leads (task 4.9). */
export const MERGE_TYPES = ["contact", "lead"] as const;
export type MergeType = (typeof MERGE_TYPES)[number];

/** Fields the kept record can take from the one merged into it. */
export const MERGE_FIELDS = [
  "name",
  "email",
  "phone",
  "title",
  "company",
  "source",
  "timezone",
] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

export const duplicatesQuery = z.object({ type: z.enum(MERGE_TYPES) });

export const mergeInput = z.object({
  type: z.enum(MERGE_TYPES),
  keepId: z.uuid(),
  mergeId: z.uuid(),
  /** Fields whose value comes from the merged record; the rest keep the kept record's. */
  take: z.array(z.enum(MERGE_FIELDS)).max(MERGE_FIELDS.length).default([]),
});
export type MergeInput = z.input<typeof mergeInput>;
