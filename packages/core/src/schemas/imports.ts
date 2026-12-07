import { z } from "zod";

export const importUpload = z.object({
  fileName: z.string().trim().min(1, { error: "Choose a file." }).max(255),
});
export const importFromLink = z.object({
  link: z.string().trim().min(1, { error: "Paste the link to the sheet." }).max(2000),
});
export const importById = z.object({ id: z.uuid() });

/** The largest sheet that can be imported, uploaded or fetched. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** What an import's rows become (task 4.5). */
export const IMPORT_TARGETS = ["lead", "contact"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];
const importTarget = z.enum(IMPORT_TARGETS, { error: "Choose leads or contacts." });

/** For a workbook: import this tab instead. */
export const importTab = z.object({
  id: z.uuid(),
  tab: z.string().trim().min(1, { error: "Choose a tab." }).max(200),
});

/** The mapping to start from: this import's own, the one saved for its headers, or a guess. */
export const importMappingSuggest = z.object({ id: z.uuid(), target: importTarget.optional() });

/** Column header → field key, for the columns being imported; columns left out are skipped. */
export const importMappingSave = z.object({
  id: z.uuid(),
  target: importTarget,
  mapping: z.record(z.string().max(500), z.string().min(1).max(80)),
});
export type ImportMappingSaveInput = z.input<typeof importMappingSave>;

export const IMPORT_ROW_ACTIONS = ["new", "update", "skip", "error"] as const;
export type ImportRowAction = (typeof IMPORT_ROW_ACTIONS)[number];

/** A page of a checked import's rows, optionally one kind only (task 4.7). */
export const importRowsQuery = z.object({
  id: z.uuid(),
  action: z.enum(IMPORT_ROW_ACTIONS).optional(),
  /** The last row number of the previous page. */
  cursor: z.number().int().min(0).nullish(),
  limit: z.number().int().min(1).max(200).default(50),
});

/**
 * Who an import's new records belong to (task 5.1): the person importing, one chosen person, or
 * shared out in turn (round-robin) between the chosen people, so each gets an even share.
 */
export const IMPORT_ASSIGN_MODES = ["me", "person", "round_robin"] as const;
export const importAssignment = z
  .object({
    mode: z.enum(IMPORT_ASSIGN_MODES),
    userIds: z.array(z.uuid()).max(100).default([]),
  })
  .refine((a) => a.mode !== "person" || a.userIds.length === 1, {
    error: "Choose who gets the new records.",
    path: ["userIds"],
  })
  .refine((a) => a.mode !== "round_robin" || a.userIds.length >= 1, {
    error: "Choose the people to share the new records between.",
    path: ["userIds"],
  });
export type ImportAssignment = z.output<typeof importAssignment>;

/** Confirm a checked import, saying who gets the new records (the importer by default). */
export const importRun = z.object({ id: z.uuid(), assign: importAssignment.optional() });
