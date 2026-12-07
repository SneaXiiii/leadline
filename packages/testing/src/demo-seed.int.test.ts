import { createHash } from "node:crypto";
import type { Transaction } from "@leadline/db";
import { DEMO_COUNTS, DEMO_WORKSPACE, demoShift, seedDemoRecords } from "@leadline/db/seed";
import { sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { test } from "./db-test.ts";
import { addMember, createUser, createWorkspace } from "./factories.ts";

// Task 6.1: `pnpm db:reset --demo` gives the same data every time. Only the dates move, by whole
// days, so the demo always ends on the day it was loaded.

const TABLES = [
  "pipelines",
  "pipeline_stages",
  "case_statuses",
  "case_priorities",
  "accounts",
  "contacts",
  "leads",
  "deals",
  "cases",
  "interactions",
  "tasks",
  "audit_log",
] as const;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Every value, with dates moved back by `shiftMs` so two runs on different days compare equal. */
function unshift(value: unknown, shiftMs: number): unknown {
  if (typeof value === "string" && TIMESTAMP.test(value)) {
    return new Date(Date.parse(value) - shiftMs).toISOString();
  }
  if (typeof value === "string" && DATE.test(value)) {
    return new Date(Date.parse(`${value}T00:00:00Z`) - shiftMs).toISOString().slice(0, 10);
  }
  if (Array.isArray(value)) return value.map((v) => unshift(v, shiftMs));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unshift(v, shiftMs)]));
  }
  return value;
}

/** Row counts and a fingerprint of everything the demo loaded into the workspace. */
async function snapshot(db: Transaction, workspaceId: string, shiftMs: number) {
  const counts: Record<string, number> = {};
  const hash = createHash("sha256");
  for (const table of TABLES) {
    const rows = await db.execute<{ row: Record<string, unknown> }>(
      sql`select to_jsonb(t) - 'search_vector' as row from ${sql.identifier(table)} t
          where workspace_id = ${workspaceId} order by id`,
    );
    counts[table] = rows.length;
    for (const { row } of rows) hash.update(JSON.stringify(unshift(row, shiftMs)));
  }
  const [latest] = await db.execute<{ at: string | null }>(
    sql`select max(occurred_at)::text as at from interactions where workspace_id = ${workspaceId}`,
  );
  return { counts, hash: hash.digest("hex"), latest: latest?.at ?? null };
}

class Rollback extends Error {}

/** Loads the demo as if on `now`, takes a snapshot and undoes the load. */
async function loadOn(
  db: Transaction,
  workspaceId: string,
  people: { id: string; role: "admin" | "manager" | "member" }[],
  now: Date,
) {
  let result: Awaited<ReturnType<typeof snapshot>> | undefined;
  await db
    .transaction(async (tx) => {
      await seedDemoRecords(tx, workspaceId, people, now);
      result = await snapshot(tx, workspaceId, demoShift(now));
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  if (!result) throw new Error("no snapshot");
  return result;
}

describe("demo seed", () => {
  test("loads the same data every time; only the dates follow the day", async ({ db }) => {
    // The demo's ids are fixed, so a demo already loaded in this database is moved out of the
    // way first (rolled back with the rest of the test).
    await db.execute(sql`delete from workspaces where id = ${DEMO_WORKSPACE.id}`);
    const { id: workspaceId } = await createWorkspace(db, { name: "Crescent Packaging" });
    const people = [];
    for (const role of ["admin", "manager", "member", "member"] as const) {
      const user = await createUser(db);
      await addMember(db, workspaceId, user.id, role);
      people.push({ id: user.id, role });
    }

    const monday = new Date("2026-12-07T12:00:00+05:00");
    const first = await loadOn(db, workspaceId, people, monday);
    const again = await loadOn(db, workspaceId, people, monday);
    const later = await loadOn(db, workspaceId, people, new Date("2026-12-10T16:45:00+05:00"));

    expect(again).toEqual(first);
    // Three days later: the same rows, every date three days on.
    expect(later.hash).toBe(first.hash);
    expect(later.counts).toEqual(first.counts);
    expect(Date.parse(later.latest ?? "") - Date.parse(first.latest ?? "")).toBe(3 * 86_400_000);

    expect(first.counts.contacts).toBe(DEMO_COUNTS.contacts);
    expect(first.counts.accounts).toBeGreaterThanOrEqual(DEMO_COUNTS.accounts);
    expect(first.counts.interactions).toBeGreaterThan(4000);
    // Nothing happened after the morning of the day it was loaded.
    expect(Date.parse(first.latest ?? "")).toBeLessThan(monday.getTime());
    // Three loads of ~12,000 rows each.
  }, 120_000);

  test("the dates move by whole days in Lahore time", () => {
    const shift = demoShift(new Date("2026-12-07T00:30:00+05:00"));
    expect(shift).toBe(demoShift(new Date("2026-12-07T23:30:00+05:00")));
    expect(demoShift(new Date("2026-12-08T00:00:00+05:00")) - shift).toBe(86_400_000);
    expect(demoShift(new Date("2026-12-01T09:00:00+05:00"))).toBe(0);
  });
});
