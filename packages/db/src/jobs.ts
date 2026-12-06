import { PgBoss } from "pg-boss";

// Background jobs with pg-boss (task 4.8), in the app's own Node process in Phase 1. pg-boss
// keeps its tables in its own `pgboss` schema, reached with the server's connection; no person's
// session ever touches it. Here, because only packages/db talks to Postgres.

export interface Jobs {
  /** Queues a job; it runs once (no automatic retry: a half-run import must not run twice). */
  send(name: string, data: object): Promise<void>;
  /** Runs `handler` for each job on the queue, one at a time; it must check the data it gets. */
  work(name: string, handler: (data: unknown) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

/** How long a job may run before pg-boss gives up on it. */
const EXPIRE_SECONDS = 60 * 60;

export async function startJobs(
  databaseUrl: string,
  queues: readonly string[],
  onError: (error: Error) => void,
): Promise<Jobs> {
  const boss = new PgBoss({ connectionString: databaseUrl, max: 4 });
  boss.on("error", onError);
  await boss.start();
  for (const name of queues) {
    if (!(await boss.getQueue(name))) {
      await boss.createQueue(name, { retryLimit: 0, expireInSeconds: EXPIRE_SECONDS });
    }
  }
  return {
    async send(name, data) {
      await boss.send(name, data, { retryLimit: 0, expireInSeconds: EXPIRE_SECONDS });
    },
    async work(name, handler) {
      await boss.work<unknown>(name, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    stop: () => boss.stop({ graceful: true }),
  };
}
