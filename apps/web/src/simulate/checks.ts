// What the simulator (task 5.8) checks after a run: no lost edits and no double claims. Plain
// functions over what the run recorded, so tests can feed them a broken history.

/** A save the simulator was told succeeded: one field, the value it saw, and what it wrote. */
export interface Write {
  user: string;
  recordId: string;
  /** The form's name for the field ("phone" is the number as typed, stored as phoneRaw). */
  field: string;
  /** What the person had in front of them for this field when they saved. */
  expected: unknown;
  value: unknown;
}

/** One update in the audit log: who changed which record, from what to what. */
export interface AuditedUpdate {
  actorId: string | null;
  entityId: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
}

const column = (field: string) => (field === "phone" ? "phoneRaw" : field);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const show = (value: unknown) => JSON.stringify(value ?? null);

/**
 * Lost edits: a save that overwrote a value its author never saw, or a save reported as done that
 * left no trace. Every successful write must match an audited update by the same person that
 * changed the field from exactly what they expected to what they wrote.
 */
export function findLostEdits(writes: readonly Write[], audit: readonly AuditedUpdate[]): string[] {
  const problems: string[] = [];
  for (const write of writes) {
    const col = column(write.field);
    const matches = audit.filter(
      (a) =>
        a.actorId === write.user &&
        a.entityId === write.recordId &&
        a.newValues !== null &&
        col in a.newValues &&
        same(a.newValues[col], write.value),
    );
    if (!matches.length) {
      problems.push(
        `${write.recordId} ${write.field}: the save of ${show(write.value)} isn't in the audit log`,
      );
    } else if (!matches.some((a) => same(a.oldValues?.[col], write.expected))) {
      const was = matches[0]?.oldValues?.[col];
      problems.push(
        `${write.recordId} ${write.field}: ${show(write.value)} overwrote ${show(was)}, ` +
          `but its author had seen ${show(write.expected)}`,
      );
    }
  }
  return problems;
}

/**
 * Tracks who holds which lead while the run goes on, and notes a double claim: "Next lead"
 * handing someone a lead another person still holds (claimed or worked within the idle limit).
 * Callers mark a lead as let go *before* asking to let it go, so a release that races a claim is
 * never mistaken for a double claim.
 */
export class ClaimTracker {
  private readonly holders = new Map<string, { user: string; renewedAt: number }>();
  readonly doubleClaims: string[] = [];
  private readonly idleMs: number;
  /** Slack for clocks and commit order around the idle limit. */
  private readonly slackMs: number;

  constructor(idleMs: number, slackMs = 5_000) {
    this.idleMs = idleMs;
    this.slackMs = slackMs;
  }

  /** The lead this person holds, if any. */
  heldBy(user: string): string | undefined {
    for (const [lead, holder] of this.holders) if (holder.user === user) return lead;
    return undefined;
  }

  /** The person is about to let go of their lead (Next lead or Release). */
  leaving(user: string): void {
    const lead = this.heldBy(user);
    if (lead) this.holders.delete(lead);
  }

  /** "Next lead" gave `user` this lead at `now`. */
  claimed(user: string, lead: string, now: number): void {
    const holder = this.holders.get(lead);
    if (holder && holder.user !== user && now - holder.renewedAt < this.idleMs - this.slackMs) {
      this.doubleClaims.push(
        `${lead}: given to ${user} while ${holder.user} held it ` +
          `(${String(Math.round((now - holder.renewedAt) / 1000))} s since their last activity)`,
      );
    }
    this.holders.set(lead, { user, renewedAt: now });
  }

  /** Activity on the lead kept the person's claim at `now`. */
  renewed(user: string, lead: string, now: number): void {
    const holder = this.holders.get(lead);
    if (holder?.user === user) holder.renewedAt = now;
  }
}
