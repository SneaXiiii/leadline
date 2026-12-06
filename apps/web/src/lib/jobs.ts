import "server-only";
import { IMPORT_JOB, runQueuedImport, type JobQueue } from "@leadline/core";
import { startJobs, type Jobs } from "@leadline/db/jobs";
import { getDb } from "./db.ts";
import { env } from "./env.ts";
import { logger } from "./logger.ts";

// pg-boss and its workers, once per server process (task 4.8). Started from instrumentation.ts
// when the server starts; dev reloads keep the same one.
const globalForJobs = globalThis as { leadlineJobs?: Promise<Jobs> | undefined };

export function startJobWorkers(): Promise<Jobs> {
  globalForJobs.leadlineJobs ??= (async () => {
    const jobs = await startJobs(env().DATABASE_URL, [IMPORT_JOB], (error) => {
      logger.error({ err: error }, "job queue error");
    });
    await jobs.work(IMPORT_JOB, async (data) => {
      try {
        await runQueuedImport(getDb(), data);
      } catch (error) {
        logger.error({ err: error }, "import job failed");
        throw error;
      }
    });
    logger.info("job workers started");
    return jobs;
  })().catch((error: unknown) => {
    // Let the next call try again rather than keep a failed start.
    globalForJobs.leadlineJobs = undefined;
    throw error;
  });
  return globalForJobs.leadlineJobs;
}

/** Sends jobs through the process's pg-boss, starting it if it isn't running yet. */
export const jobQueue: JobQueue = {
  async send(name, data) {
    const jobs = await startJobWorkers();
    await jobs.send(name, data);
  },
};
