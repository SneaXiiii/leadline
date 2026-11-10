export type AppEnv = "local" | "preview" | "staging" | "production";

const APP_ENVS: readonly AppEnv[] = ["local", "preview", "staging", "production"];

/**
 * Which environment this is, from APP_ENV. When APP_ENV is missing, a production build
 * counts as production, so dev tools can never switch on by accident.
 */
export function appEnv(env: NodeJS.ProcessEnv = process.env): AppEnv {
  const value = env.APP_ENV;
  if (value) {
    if (!APP_ENVS.includes(value as AppEnv)) {
      throw new Error(`APP_ENV must be one of ${APP_ENVS.join(", ")}, not "${value}"`);
    }
    return value as AppEnv;
  }
  return env.NODE_ENV === "production" ? "production" : "local";
}

/** Dev login and the dev tools panel exist everywhere except production. */
export function devToolsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return appEnv(env) !== "production";
}

/** Reads a required variable, with an error that says which one is missing. */
export function requireEnv(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
