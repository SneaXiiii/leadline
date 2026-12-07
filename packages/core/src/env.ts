import { z } from "zod";

/** A blank value in an env file counts as missing. */
const blankAsMissing = (value: unknown) => (value === "" ? undefined : value);
const required = <T extends z.ZodType>(schema: T) => z.preprocess(blankAsMissing, schema);

const flag = () =>
  required(
    z.enum(["true", "false"], { error: 'must be "true" or "false"' }).default("false"),
  ).transform((value) => value === "true");

/** Every variable the server reads. `.env.example` lists the same names. */
export const serverEnvSchema = z.object({
  DATABASE_URL: required(z.url({ error: "must be a postgresql:// URL" })),
  NEXT_PUBLIC_SUPABASE_URL: required(z.url({ error: "must be a URL" })),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: required(z.string({ error: "required" })),
  SUPABASE_SECRET_KEY: required(z.string({ error: "required" })),
  DEMO_LOGIN: flag(),
  /** Set by `pnpm demo` (task 6.2): lets a production build offer one-click sign-in. */
  LEADLINE_DEMO: flag(),
  LOG_LEVEL: required(
    z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"], {
        error: "must be one of fatal, error, warn, info, debug, trace, silent",
      })
      .default("info"),
  ),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type EnvCheck<T> = { ok: true; env: T } | { ok: false; message: string };

/**
 * Validates environment variables against `schema`. On failure the message names every missing
 * or invalid variable (never its value, which may be a secret) and says how to fix it.
 */
export function checkEnv<T>(
  schema: z.ZodType<T>,
  source: Record<string, string | undefined>,
): EnvCheck<T> {
  const result = schema.safeParse(source);
  if (result.success) return { ok: true, env: result.data };
  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join(".");
    const reason = source[name] === undefined || source[name] === "" ? "required" : issue.message;
    return `  - ${name}: ${reason}`;
  });
  return {
    ok: false,
    message: [
      "Leadline can't start: these environment variables are missing or invalid:",
      ...problems,
      "Copy .env.example to .env.local at the repo root and fill it in.",
      "For the local Supabase stack, `pnpm db:start` then `pnpm env:local` fills it in for you.",
    ].join("\n"),
  };
}

/** Validates the server's environment, throwing with a readable message when it's wrong. */
export function loadServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const result = checkEnv(serverEnvSchema, source);
  if (!result.ok) throw new Error(result.message);
  return result.env;
}
