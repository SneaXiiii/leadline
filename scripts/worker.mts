// The background worker: `npm run worker`. Runs the jobs the web app queues (see src/jobs).
// Answers GET /health on WORKER_PORT (default 3001) so hosts and tests can tell it is up.
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "../src/db";
import { jobs, startQueue } from "../src/jobs";
import { startClockSync } from "../src/lib/dev/clock";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set. Run `npm run env:local` first.");
const port = Number(process.env.WORKER_PORT ?? 3001);

const boss = await startQueue(databaseUrl, { work: true });
const { db, close } = connect(databaseUrl, { max: 2 });
const stopClockSync = startClockSync(() => db);

const health = createServer((request, response) => {
  if (request.url !== "/health") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ ok: true, jobs: Object.keys(jobs) }));
});
health.listen(port, () => {
  console.log(
    `Worker running ${Object.keys(jobs).join(", ")}; health on http://localhost:${port}/health`,
  );
});

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, finishing running jobs...`);
  stopClockSync();
  health.close();
  // Lets running jobs finish, for up to 30 seconds.
  await boss.stop({ graceful: true, timeout: 30_000, close: true });
  await close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
