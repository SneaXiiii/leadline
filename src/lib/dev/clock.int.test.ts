import { describe, expect } from "vitest";
import { FakeClock, ShiftedClock, SystemClock } from "@/providers";
import { test } from "@/test/db";
import { advanceClock, readClockOffset, resetClock, syncClock } from "./clock";

const HOUR = 60 * 60_000;
const START = "2026-03-01T10:00:00.000Z";
const appClock = () => new ShiftedClock(new FakeClock(START));

describe("shared fake clock", () => {
  test("starts at real time", async ({ db }) => {
    expect(await readClockOffset(db)).toBe(0);
  });

  test("moving the clock in one process moves it in another after a sync", async ({ db }) => {
    const web = appClock();
    const worker = appClock();

    await advanceClock(db, 2 * HOUR, web);
    await advanceClock(db, HOUR, web);
    expect(web.now().toISOString()).toBe("2026-03-01T13:00:00.000Z");
    expect(worker.now().toISOString()).toBe(START);

    await syncClock(db, worker);
    expect(worker.now().toISOString()).toBe("2026-03-01T13:00:00.000Z");
  });

  test("resets to real time, and only moves forward", async ({ db }) => {
    const clock = appClock();
    await advanceClock(db, HOUR, clock);
    await resetClock(db, clock);
    expect(clock.now().toISOString()).toBe(START);
    expect(await readClockOffset(db)).toBe(0);
    await expect(advanceClock(db, -HOUR, clock)).rejects.toThrow(/only move forward/);
  });

  test("leaves a real clock alone", async ({ db }) => {
    await advanceClock(db, HOUR, appClock());
    const real = new SystemClock();
    await syncClock(db, real);
    expect(Math.abs(real.now().getTime() - Date.now())).toBeLessThan(5000);
  });
});
