/** Source of the current time. Inject this instead of calling `new Date()` so tests can move time. */
export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** A clock that only moves when told to. Used to fire reminders and expire claims instantly. */
export class FakeClock implements Clock {
  private current: number;

  constructor(start: Date | string = "2026-01-05T09:00:00Z") {
    this.current = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  set(time: Date | string): void {
    this.current = new Date(time).getTime();
  }

  advance(ms: number): void {
    if (ms < 0) throw new Error("FakeClock can only move forward");
    this.current += ms;
  }

  advanceMinutes(minutes: number): void {
    this.advance(minutes * 60_000);
  }
}

/**
 * Real time, plus however far it has been moved forward. This is the running app's clock when
 * PROVIDERS=fake, so the app shows sensible times but the dev tools can still jump ahead.
 */
export class ShiftedClock implements Clock {
  private offsetMs = 0;

  constructor(private readonly base: Clock = new SystemClock()) {}

  now(): Date {
    return new Date(this.base.now().getTime() + this.offsetMs);
  }

  /** How far ahead of real time this clock is, in milliseconds. */
  get offset(): number {
    return this.offsetMs;
  }

  advance(ms: number): void {
    if (ms < 0) throw new Error("ShiftedClock can only move forward");
    this.offsetMs += ms;
  }

  setOffset(ms: number): void {
    if (ms < 0) throw new Error("ShiftedClock can only move forward");
    this.offsetMs = ms;
  }

  /** Back to real time. */
  reset(): void {
    this.offsetMs = 0;
  }
}
