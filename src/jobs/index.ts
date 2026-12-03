import { PgBoss } from "pg-boss";
import { getDb } from "@/db";
import { failImport, runImport } from "@/modules/import/service";
import { getProviders } from "@/providers";

/**
 * Background jobs. The queue lives in Postgres (pg-boss, in its own `pgboss` schema), the web app
 * only adds jobs, and `npm run worker` runs them. To add a job, add an entry to `jobs` below.
 */
interface JobDefinition<Data extends object> {
  /** What the dev panel shows next to the job name. */
  description: string;
  /** How many more times a failed job is tried before it is marked failed. */
  retryLimit: number;
  /** Seconds to wait before a retry. */
  retryDelaySeconds: number;
  /** Does the work. `attempt` is 1 the first time, 2 on the first retry, and so on. */
  handler(data: Data, attempt: number): Promise<object | void>;
}

const defineJob = <Data extends object>(job: JobDefinition<Data>) => job;

const IMPORT_RETRIES = 2;

export const jobs = {
  /** Does nothing useful: proves the worker runs jobs and retries failures. */
  "dev.test": defineJob<{ fail?: "once" | "always" }>({
    description: "Test job for the dev panel",
    retryLimit: 1,
    retryDelaySeconds: 0,
    async handler(data, attempt) {
      if (data.fail === "always" || (data.fail === "once" && attempt === 1)) {
        throw new Error(`Failed on purpose (attempt ${attempt})`);
      }
      return { ok: true, attempts: attempt };
    },
  }),

  /** Reads an uploaded file or a connected sheet and creates its leads (task 1.3). */
  "import.run": defineJob<{ importId: string }>({
    description: "Import leads from a file or sheet",
    retryLimit: IMPORT_RETRIES,
    retryDelaySeconds: 5,
    async handler({ importId }, attempt) {
      const db = getDb();
      try {
        return await runImport(db, getProviders(), importId);
      } catch (err) {
        // A retry carries on where this attempt stopped. After the last one, the user is told.
        if (attempt > IMPORT_RETRIES) {
          await failImport(
            db,
            importId,
            "Something went wrong during the import. Please try again.",
          );
        }
        throw err;
      }
    },
  }),
};

export type JobName = keyof typeof jobs;
export type JobData<Name extends JobName> = Parameters<(typeof jobs)[Name]["handler"]>[0];

export interface QueueOptions {
  /** Run jobs in this process. The web app leaves this off; the worker turns it on. */
  work?: boolean;
  /** How often an idle worker looks for jobs. Tests lower it. */
  pollingIntervalSeconds?: number;
}

/** Connects to the queue, creating it on first use. Call `stop()` on the result when done. */
export async function startQueue(databaseUrl: string, options: QueueOptions = {}): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString: databaseUrl, max: 4 });
  boss.on("error", (err) => console.error("Job queue error:", err));
  await boss.start();

  for (const name of Object.keys(jobs) as JobName[]) {
    await boss.createQueue(name);
    if (!options.work) continue;
    // Each queue only ever holds its own job's data, which the type system can't see here.
    const job = jobs[name] as JobDefinition<object>;
    await boss.work<object>(
      name,
      { pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 },
      async ([queued]) => job.handler(queued.data, queued.retryCount + 1),
    );
  }
  return boss;
}

/** Adds a job to the queue and returns its id. */
export async function enqueue<Name extends JobName>(
  boss: PgBoss,
  name: Name,
  data: JobData<Name>,
): Promise<string> {
  const { retryLimit, retryDelaySeconds } = jobs[name];
  const id = await boss.send(name, data, { retryLimit, retryDelay: retryDelaySeconds });
  if (!id) throw new Error(`The queue did not accept the ${name} job`);
  return id;
}

export interface JobView {
  id: string;
  name: string;
  state: "created" | "retry" | "active" | "completed" | "cancelled" | "failed";
  /** How many times the job has been retried so far. */
  retries: number;
  data: object;
  /** What the handler returned, or the error that failed it. */
  output: object | null;
  createdOn: Date;
  completedOn: Date | null;
}

/** The most recent jobs across every queue, newest first. For the dev panel. */
export async function listJobs(boss: PgBoss, limit = 50): Promise<JobView[]> {
  const perQueue = await Promise.all(
    Object.keys(jobs).map((name) => boss.findJobs<object>(name, { limit: 1000 })),
  );
  return perQueue
    .flat()
    .sort((a, b) => b.createdOn.getTime() - a.createdOn.getTime())
    .slice(0, limit)
    .map((job) => ({
      id: job.id,
      name: job.name,
      state: job.state,
      retries: job.retryCount,
      data: job.data,
      output: job.output ?? null,
      createdOn: job.createdOn,
      completedOn: job.completedOn,
    }));
}
