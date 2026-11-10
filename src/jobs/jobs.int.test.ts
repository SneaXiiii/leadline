import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "@/test/database-url";
import { enqueue, listJobs, startQueue, type JobView } from "./index";

// A real queue with a real worker in this process, on the test database.
let boss: PgBoss;

beforeAll(async () => {
  boss = await startQueue(testDatabaseUrl(), { work: true, pollingIntervalSeconds: 0.5 });
});

afterAll(async () => {
  await boss?.stop({ graceful: false, close: true });
});

/** Waits until the job is finished one way or the other, then returns how it looks in the panel. */
async function finished(id: string): Promise<JobView> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const job = (await listJobs(boss)).find((row) => row.id === id);
    if (job && (job.state === "completed" || job.state === "failed")) return job;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Job ${id} did not finish in time`);
}

describe("background worker", () => {
  it("runs a job and shows it in the job list", async () => {
    const id = await enqueue(boss, "dev.test", {});
    const job = await finished(id);
    expect(job).toMatchObject({
      name: "dev.test",
      state: "completed",
      retries: 0,
      output: { ok: true, attempts: 1 },
    });
    expect(job.completedOn).toBeInstanceOf(Date);
  });

  it("retries a job once when it fails, then completes it", async () => {
    const id = await enqueue(boss, "dev.test", { fail: "once" });
    expect(await finished(id)).toMatchObject({
      state: "completed",
      retries: 1,
      data: { fail: "once" },
      output: { ok: true, attempts: 2 },
    });
  });

  it("marks a job failed, with the error, once its retries run out", async () => {
    const id = await enqueue(boss, "dev.test", { fail: "always" });
    const job = await finished(id);
    expect(job).toMatchObject({ state: "failed", retries: 1 });
    expect(JSON.stringify(job.output)).toContain("Failed on purpose (attempt 2)");
  });

  it("lists the newest job first", async () => {
    const id = await enqueue(boss, "dev.test", {});
    expect((await listJobs(boss))[0].id).toBe(id);
    await finished(id);
  });
});
