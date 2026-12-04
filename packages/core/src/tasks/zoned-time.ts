// Wall-clock times in a named timezone, without a date library: Intl knows every IANA zone and
// its daylight-saving rules.

/** True if `zone` is an IANA timezone this runtime knows, e.g. "Asia/Karachi". */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock reading of `instant` in `zone`, as if it were UTC. */
function wallClockAsUtc(instant: Date, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
}

/** How far `zone` is ahead of UTC at `instant`, in milliseconds. */
export function zoneOffsetMs(instant: Date, zone: string): number {
  return wallClockAsUtc(instant, zone) - Math.floor(instant.getTime() / 1000) * 1000;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * The instant at which clocks in `zone` read `local` ("2026-12-05T15:30"). In a daylight-saving
 * gap the time is moved forward by the gap; in an overlap the earlier instant is used.
 */
export function zonedToInstant(local: string, zone: string): Date {
  const match = LOCAL.exec(local);
  if (!match) throw new RangeError(`not a local date-time: ${local}`);
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const day = 24 * 60 * 60 * 1000;
  // The zone's offset a day either side covers any daylight-saving change in between.
  const before = asUtc - zoneOffsetMs(new Date(asUtc - day), zone);
  const after = asUtc - zoneOffsetMs(new Date(asUtc + day), zone);
  for (const candidate of [Math.min(before, after), Math.max(before, after)]) {
    if (instantToZoned(new Date(candidate), zone) === local) return new Date(candidate);
  }
  // In a gap no instant reads `local`; the offset from before the jump lands just after it.
  return new Date(before);
}

/** `instant` as a local date-time string ("2026-12-05T15:30") in `zone`. */
export function instantToZoned(instant: Date, zone: string): string {
  return new Date(wallClockAsUtc(instant, zone)).toISOString().slice(0, 16);
}

/** The start of the day containing `instant` in `zone`, and the start of the next one. */
export function dayBounds(instant: Date, zone: string): { start: Date; end: Date } {
  const today = instantToZoned(instant, zone).slice(0, 10);
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    start: zonedToInstant(`${today}T00:00`, zone),
    end: zonedToInstant(`${next.toISOString().slice(0, 10)}T00:00`, zone),
  };
}
