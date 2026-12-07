import { describe, expect, test } from "vitest";
import { ClaimTracker, findLostEdits, type AuditedUpdate, type Write } from "./checks.ts";

// The simulator's checks must catch what they look for, or a passing run means nothing.

const write = (overrides: Partial<Write> = {}): Write => ({
  user: "ali",
  recordId: "hina",
  field: "title",
  expected: "Buyer",
  value: "Head buyer",
  ...overrides,
});
const update = (overrides: Partial<AuditedUpdate> = {}): AuditedUpdate => ({
  actorId: "ali",
  entityId: "hina",
  oldValues: { title: "Buyer" },
  newValues: { title: "Head buyer" },
  ...overrides,
});

describe("findLostEdits", () => {
  test("a save that changed what its author saw is fine", () => {
    expect(findLostEdits([write()], [update()])).toEqual([]);
    // The phone is compared as typed.
    expect(
      findLostEdits(
        [write({ field: "phone", expected: "0300 1", value: "0300 2" })],
        [update({ oldValues: { phoneRaw: "0300 1" }, newValues: { phoneRaw: "0300 2" } })],
      ),
    ).toEqual([]);
  });

  test("a save that overwrote a value its author hadn't seen is a lost edit", () => {
    const [problem] = findLostEdits([write()], [update({ oldValues: { title: "Owner" } })]);
    expect(problem).toContain(`overwrote "Owner", but its author had seen "Buyer"`);
  });

  test("a save reported as done with no audit entry is a lost edit", () => {
    expect(findLostEdits([write()], [update({ actorId: "sara" })])).toEqual([
      `hina title: the save of "Head buyer" isn't in the audit log`,
    ]);
  });
});

describe("ClaimTracker", () => {
  const MINUTE = 60_000;

  test("two people holding one lead is a double claim", () => {
    const claims = new ClaimTracker(15 * MINUTE);
    claims.claimed("ali", "amna", 0);
    claims.claimed("sara", "amna", MINUTE);
    expect(claims.doubleClaims).toHaveLength(1);
    expect(claims.doubleClaims[0]).toContain("given to sara while ali held it");
  });

  test("a lead let go, or idle past the limit, can go to someone else; activity keeps it", () => {
    const claims = new ClaimTracker(15 * MINUTE);
    claims.claimed("ali", "amna", 0);
    claims.leaving("ali");
    claims.claimed("sara", "amna", MINUTE);
    claims.renewed("sara", "amna", 10 * MINUTE);
    claims.claimed("ali", "amna", 20 * MINUTE);
    expect(claims.doubleClaims).toEqual([
      "amna: given to ali while sara held it (600 s since their last activity)",
    ]);

    const later = new ClaimTracker(15 * MINUTE);
    later.claimed("ali", "amna", 0);
    later.claimed("sara", "amna", 16 * MINUTE);
    expect(later.doubleClaims).toEqual([]);
    expect(later.heldBy("sara")).toBe("amna");
    expect(later.heldBy("ali")).toBeUndefined();
  });
});
