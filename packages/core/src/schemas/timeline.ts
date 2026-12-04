import { z } from "zod";
import { LIST_TYPES } from "./lists.ts";

export const INTERACTION_TYPES = ["call", "email", "whatsapp", "meeting", "note"] as const;
export type InteractionTypeName = (typeof INTERACTION_TYPES)[number];
export const DIRECTIONS = ["inbound", "outbound"] as const;
export const CALL_OUTCOMES = [
  "connected",
  "no_answer",
  "busy",
  "voicemail",
  "wrong_number",
] as const;

export const INTERACTION_LABELS: Record<InteractionTypeName, string> = {
  call: "Call",
  email: "Email",
  whatsapp: "WhatsApp message",
  meeting: "Meeting",
  note: "Note",
};

/** Things that count as being in touch; a note is written about someone, not to them. */
export const CONTACT_TYPES: ReadonlySet<InteractionTypeName> = new Set([
  "call",
  "email",
  "whatsapp",
  "meeting",
]);

/** Log one activity on a record's timeline (task 3.3). */
export const activityInput = z
  .object({
    type: z.enum(INTERACTION_TYPES),
    /** The record it's logged on; the service links its contact and company too. */
    record: z.object({ type: z.enum(LIST_TYPES), id: z.uuid({ error: "Choose a valid record." }) }),
    /** When it happened; defaults to now. Can't be in the future. */
    occurredAt: z.iso.datetime({ offset: true, error: "Use a date and time." }).optional(),
    direction: z.enum(DIRECTIONS).optional(),
    subject: z
      .string()
      .trim()
      .max(200, { error: "Keep the subject under 200 characters." })
      .transform((v) => (v === "" ? undefined : v))
      .optional(),
    body: z.string().trim().max(100_000, { error: "That's too long for one entry." }).default(""),
    callOutcome: z.enum(CALL_OUTCOMES).optional(),
    durationSeconds: z
      .number()
      .int()
      .min(0, { error: "Duration can't be negative." })
      .max(86_400, { error: "Use at most 24 hours." })
      .optional(),
  })
  .refine((a) => a.type === "call" || a.callOutcome === undefined, {
    error: "Only calls have an outcome.",
    path: ["callOutcome"],
  })
  .refine((a) => a.type !== "note" || a.body !== "", {
    error: "Write the note.",
    path: ["body"],
  });
export type ActivityInput = z.input<typeof activityInput>;

export const timelineQuery = z.object({
  record: z.object({ type: z.enum(LIST_TYPES), id: z.uuid() }),
  /** Opaque cursor from the previous page. */
  cursor: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
