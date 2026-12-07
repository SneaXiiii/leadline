// Runs once when the server starts: start the background job workers (task 4.8) in this Node
// process. Skipped on the Edge runtime and while building.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startJobWorkers } = await import("./lib/jobs.ts");
  await startJobWorkers();
}
