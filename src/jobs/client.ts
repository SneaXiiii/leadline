import type { PgBoss } from "pg-boss";
import { requireEnv } from "@/lib/env";
import { startQueue } from "./index";

// Kept on globalThis so Next.js dev reloads don't open a new queue connection each time.
const globalForQueue = globalThis as { leadlineQueue?: Promise<PgBoss> };

/** The web app's connection to the job queue. It adds and lists jobs; the worker runs them. */
export function getQueue(): Promise<PgBoss> {
  globalForQueue.leadlineQueue ??= startQueue(
    requireEnv("DATABASE_URL", process.env.DATABASE_URL),
  ).catch((err) => {
    globalForQueue.leadlineQueue = undefined;
    throw err;
  });
  return globalForQueue.leadlineQueue;
}
