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
