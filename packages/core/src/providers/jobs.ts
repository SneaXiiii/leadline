import { z } from "zod";

/**
 * Background jobs (task 4.8). The app sends them with pg-boss (`@leadline/db/jobs`); tests use
 * `MemoryJobQueue` and run the handler themselves.
 */
export interface JobQueue {
  send(name: string, data: object): Promise<void>;
}

/** The job that runs a checked import. */
export const IMPORT_JOB = "import.run";
export const importJobData = z.object({
  importId: z.uuid(),
  /** Who confirmed the import: it runs as them. */
  userId: z.uuid(),
});
export type ImportJobData = z.infer<typeof importJobData>;

/** Keeps sent jobs in memory, for tests. */
export class MemoryJobQueue implements JobQueue {
  readonly sent: { name: string; data: object }[] = [];

  send(name: string, data: object): Promise<void> {
    this.sent.push({ name, data });
    return Promise.resolve();
  }
}
