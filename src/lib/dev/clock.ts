import { eq } from "drizzle-orm";
import { schema, type Db } from "@/db";
import { getProviders, ShiftedClock, type Clock } from "@/providers";

const { devState } = schema;
const KEY = "clock_offset_ms";

/**
 * The fake clock's offset is stored in the database so the web app and the worker, which are
 * separate processes, jump forward together. Each process copies it onto its own clock with
 * `syncClock`, every couple of seconds and right after it changes.
 */
export async function readClockOffset(db: Db): Promise<number> {
  const [row] = await db.select().from(devState).where(eq(devState.key, KEY));
  return typeof row?.value === "number" ? row.value : 0;
}

async function writeClockOffset(db: Db, offsetMs: number): Promise<void> {
  await db
    .insert(devState)
    .values({ key: KEY, value: offsetMs })
    .onConflictDoUpdate({ target: devState.key, set: { value: offsetMs, updatedAt: new Date() } });
}

/** Copies the stored offset onto this process's clock. Does nothing for a real clock. */
export async function syncClock(db: Db, clock: Clock = getProviders().clock): Promise<void> {
  if (clock instanceof ShiftedClock) clock.setOffset(await readClockOffset(db));
}

/** Moves app time forward for every process. */
export async function advanceClock(db: Db, ms: number, clock?: Clock): Promise<void> {
  if (!(ms > 0)) throw new Error("The clock can only move forward");
  await writeClockOffset(db, (await readClockOffset(db)) + ms);
  await syncClock(db, clock);
}

/** Puts app time back to real time for every process. */
export async function resetClock(db: Db, clock?: Clock): Promise<void> {
  await writeClockOffset(db, 0);
  await syncClock(db, clock);
}

/** Keeps this process's clock in step with the stored offset. Returns a function that stops it. */
export function startClockSync(getDb: () => Db, intervalMs = 2000): () => void {
  if (!(getProviders().clock instanceof ShiftedClock)) return () => {};
  const timer = setInterval(() => {
    // A database blip just means the clock catches up on the next tick.
    syncClock(getDb()).catch(() => {});
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
