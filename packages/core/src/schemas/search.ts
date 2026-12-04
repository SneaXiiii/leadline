import { z } from "zod";

export const searchQuery = z.object({
  q: z.string().trim().min(2, { error: "Type at least 2 characters." }).max(200),
  limit: z.number().int().min(1).max(50).optional(),
});
export type SearchQuery = z.infer<typeof searchQuery>;

/** Marks around the matching words in snippets; the UI turns them into highlights. */
export const MATCH_START = "⁣[";
export const MATCH_END = "]⁣";
