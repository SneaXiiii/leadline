import "server-only";
import { loadServerEnv, type ServerEnv } from "@leadline/core";

let cached: ServerEnv | undefined;

/** The validated server environment (next.config.ts already refused to start if it's wrong). */
export function env(): ServerEnv {
  cached ??= loadServerEnv(process.env);
  return cached;
}
