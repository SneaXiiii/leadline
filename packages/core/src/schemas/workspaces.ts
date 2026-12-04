import { z } from "zod";
import { emailField, newPasswordField } from "./auth.ts";

const name = (what: string) =>
  z
    .string()
    .trim()
    .min(1, { error: `Enter ${what}.` })
    .max(100, { error: "Use at most 100 characters." });

export const setupInput = z.object({
  workspaceName: name("your company's name"),
  fullName: name("your name"),
  email: emailField,
  password: newPasswordField,
});
export type SetupInput = z.infer<typeof setupInput>;
