import { z } from "zod";

/** An email address as people type it: trimmed and compared case-insensitively. */
export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Enter a valid email address." }));

export const signInInput = z.object({
  email: emailField,
  password: z.string().min(1, { error: "Enter your password." }),
});
export type SignInInput = z.infer<typeof signInInput>;

/** Supabase's local minimum is 6; Leadline asks for more. */
export const newPasswordField = z
  .string()
  .min(8, { error: "Use at least 8 characters." })
  .max(72, { error: "Use at most 72 characters." });
