/** Runs once when the Next.js server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ devToolsEnabled }, { startClockSync }, { getDb }] = await Promise.all([
    import("@/lib/env"),
    import("@/lib/dev/clock"),
    import("@/db"),
  ]);
  // With fake providers, follow the fake clock when the dev tools (or the worker) move it.
  if (devToolsEnabled()) startClockSync(getDb);
}
