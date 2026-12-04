import { describe, expect, test } from "vitest";
import { dayBounds, instantToZoned, isTimeZone, zonedToInstant } from "./zoned-time.ts";

describe("zoned time", () => {
  test.each([
    ["2026-12-05T15:30", "Asia/Karachi", "2026-12-05T10:30:00.000Z"],
    ["2026-12-05T15:30", "Asia/Dubai", "2026-12-05T11:30:00.000Z"],
    ["2026-12-05T09:00", "America/New_York", "2026-12-05T14:00:00.000Z"],
    ["2026-07-05T09:00", "America/New_York", "2026-07-05T13:00:00.000Z"],
    ["2026-12-05T00:00", "Asia/Kolkata", "2026-12-04T18:30:00.000Z"],
    // Clocks jump from 02:00 to 03:00 in New York on 8 Mar 2026: 02:30 doesn't exist.
    ["2026-03-08T02:30", "America/New_York", "2026-03-08T07:30:00.000Z"],
    // On 1 Nov 2026 01:30 happens twice in New York: the first one is used.
    ["2026-11-01T01:30", "America/New_York", "2026-11-01T05:30:00.000Z"],
  ])("%s in %s is %s", (local, zone, utc) => {
    expect(zonedToInstant(local, zone).toISOString()).toBe(utc);
  });

  test("round trips", () => {
    const instant = new Date("2026-12-05T10:30:00Z");
    expect(instantToZoned(instant, "Asia/Karachi")).toBe("2026-12-05T15:30");
    expect(instantToZoned(instant, "Europe/London")).toBe("2026-12-05T10:30");
  });

  test("a day in Karachi runs 19:00 to 19:00 UTC", () => {
    const { start, end } = dayBounds(new Date("2026-12-05T20:00:00Z"), "Asia/Karachi");
    expect([start.toISOString(), end.toISOString()]).toEqual([
      "2026-12-05T19:00:00.000Z",
      "2026-12-06T19:00:00.000Z",
    ]);
  });

  test("isTimeZone", () => {
    expect(isTimeZone("Asia/Karachi")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
  });
});
