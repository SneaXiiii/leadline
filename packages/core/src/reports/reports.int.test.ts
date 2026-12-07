import { withUser, type Transaction } from "@leadline/db";
import { DEMO_WORKSPACE, seedDemoRecords } from "@leadline/db/seed";
import { addMember, createUser, createWorkspace } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { FakeClock } from "../providers/clock.ts";
import { INTERACTION_TYPES } from "../schemas/timeline.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { getReports, weekSoFar } from "./reports.ts";

// Task 6.5: the reports page's numbers match a hand count on the demo seed.

/** Wednesday 9 Dec 2026, 15:00 in Karachi: "this week" is Monday 7th to today. */
const NOW = new Date("2026-12-09T10:00:00Z");
const PKT_MS = 5 * 3_600_000; // Asia/Karachi has no daylight saving.

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

/** A workspace like the demo's (Karachi time, four people) with the demo records loaded. */
async function loadDemo(db: Transaction) {
  // The demo's ids are fixed: move a demo already in this database out of the way (rolled back).
  await db.execute(sql`delete from workspaces where id = ${DEMO_WORKSPACE.id}`);
  const { id: workspaceId } = await createWorkspace(db, { name: "Crescent Packaging" });
  const people: { id: string; role: "admin" | "manager" | "member" }[] = [];
  for (const role of ["admin", "manager", "member", "member"] as const) {
    const user = await createUser(db);
    await addMember(db, workspaceId, user.id, role);
    people.push({ id: user.id, role });
  }
  await seedDemoRecords(db, workspaceId, people, NOW);
  const [admin, , member] = people;
  if (!admin || !member) throw new Error("no people");
  return {
    workspaceId,
    admin: await memberOf(db, admin.id),
    member: await memberOf(db, member.id),
  };
}

/** Counts `values` one by one: the hand count. */
function tally(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

describe("reports (task 6.5)", () => {
  test("match a hand count of the demo seed's raw rows", async ({ db }) => {
    const { workspaceId, admin } = await loadDemo(db);
    const reports = await getReports(db, admin, { clock: new FakeClock(NOW) });

    // Leads by status: every status listed, zero or not.
    const leads = await db.execute<{ status: string }>(
      sql`select status from leads where workspace_id = ${workspaceId} and archived_at is null`,
    );
    const leadCount = tally(leads.map((r) => r.status));
    expect(reports.leadsByStatus.map((r) => r.status)).toEqual([
      "new",
      "contacted",
      "qualified",
      "unqualified",
      "converted",
    ]);
    for (const row of reports.leadsByStatus) expect(row.leads).toBe(leadCount.get(row.status) ?? 0);
    expect(reports.leadsByStatus.reduce((n, r) => n + r.leads, 0)).toBe(leads.length);
    expect(leads.length).toBeGreaterThan(300);

    // Deals by stage, in each pipeline's order.
    const deals = await db.execute<{ stage_id: string }>(
      sql`select stage_id from deals where workspace_id = ${workspaceId} and archived_at is null`,
    );
    const dealCount = tally(deals.map((r) => r.stage_id));
    const stages = await db.execute<{ id: string; name: string }>(
      sql`select s.id, s.name from pipeline_stages s join pipelines p on p.id = s.pipeline_id
          where s.workspace_id = ${workspaceId} and s.archived_at is null
          order by p.position, s.position`,
    );
    const reported = reports.dealsByStage.flatMap((p) => p.stages);
    expect(reported.map((s) => s.name)).toEqual(stages.map((s) => s.name));
    for (const stage of reported) expect(stage.deals).toBe(dealCount.get(stage.stageId) ?? 0);
    expect(reported.reduce((n, s) => n + s.deals, 0)).toBe(deals.length);

    // Open cases by status: open statuses only.
    const cases = await db.execute<{ status_id: string; kind: string }>(
      sql`select c.status_id, st.kind from cases c join case_statuses st on st.id = c.status_id
          where c.workspace_id = ${workspaceId} and c.archived_at is null`,
    );
    const openCount = tally(cases.filter((c) => c.kind === "open").map((c) => c.status_id));
    expect(reports.openCasesByStatus.length).toBeGreaterThan(0);
    for (const row of reports.openCasesByStatus) {
      expect(row.cases).toBe(openCount.get(row.statusId) ?? 0);
    }
    expect(reports.openCasesByStatus.reduce((n, r) => n + r.cases, 0)).toBe(
      [...openCount.values()].reduce((n, v) => n + v, 0),
    );

    // Activity this week: timeline entries per author and type, Monday to today, Karachi time.
    expect(reports.week).toEqual({ from: "2026-12-07", to: "2026-12-09" });
    const entries = await db.execute<{ created_by: string; type: string; at: string }>(
      sql`select created_by, type, occurred_at::text as at from interactions
          where workspace_id = ${workspaceId}`,
    );
    const thisWeek = entries.filter((e) => {
      const day = new Date(Date.parse(e.at) + PKT_MS).toISOString().slice(0, 10);
      return day >= "2026-12-07" && day <= "2026-12-09";
    });
    expect(thisWeek.length).toBeGreaterThan(0);
    const byPersonType = tally(thisWeek.map((e) => `${e.created_by}/${e.type}`));
    expect(reports.activityThisWeek).toHaveLength(4);
    for (const person of reports.activityThisWeek) {
      for (const type of INTERACTION_TYPES) {
        expect(person.byType[type]).toBe(byPersonType.get(`${person.userId ?? ""}/${type}`) ?? 0);
      }
    }
    expect(reports.activityThisWeek.reduce((n, p) => n + p.total, 0)).toBe(thisWeek.length);
    // Most active first.
    const totals = reports.activityThisWeek.map((p) => p.total);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  }, 120_000);

  test("a member's report counts only the records they can see", async ({ db }) => {
    const { admin, member } = await loadDemo(db);
    const clock = new FakeClock(NOW);
    const everyone = await getReports(db, admin, { clock });
    const mine = await getReports(db, member, { clock });

    // The same count, made directly under the member's own row-level security.
    const [visible] = await withUser(db, member.userId, (tx) =>
      tx.execute<{ leads: number; deals: number }>(sql`
        select (select count(*)::int from leads where archived_at is null) as leads,
               (select count(*)::int from deals where archived_at is null) as deals`),
    );
    const sum = (rows: { leads: number }[]) => rows.reduce((n, r) => n + r.leads, 0);
    expect(sum(mine.leadsByStatus)).toBe(visible?.leads);
    expect(mine.dealsByStage.flatMap((p) => p.stages).reduce((n, s) => n + s.deals, 0)).toBe(
      visible?.deals,
    );
    expect(sum(mine.leadsByStatus)).toBeLessThan(sum(everyone.leadsByStatus));
    expect(sum(mine.leadsByStatus)).toBeGreaterThan(0);
  }, 120_000);

  test("an empty workspace reports zeros, with the whole team listed", async ({ db }) => {
    const { id: workspaceId } = await createWorkspace(db);
    const user = await createUser(db, { fullName: "Hina Ali" });
    await addMember(db, workspaceId, user.id, "admin");
    const reports = await getReports(db, await memberOf(db, user.id), {
      clock: new FakeClock(NOW),
    });
    expect(reports.leadsByStatus.every((r) => r.leads === 0)).toBe(true);
    expect(reports.activityThisWeek).toEqual([
      {
        userId: user.id,
        name: "Hina Ali",
        byType: { call: 0, email: 0, whatsapp: 0, meeting: 0, note: 0 },
        total: 0,
      },
    ]);
  });
});

describe("weekSoFar", () => {
  test("runs from Monday to today in the workspace's timezone", () => {
    // Sunday 13 Dec, 23:30 in Karachi: still the week that began on Monday 7th.
    expect(weekSoFar(new Date("2026-12-13T18:30:00Z"), "Asia/Karachi")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    // Half an hour later it's Monday 14th there, though still Sunday in UTC.
    expect(weekSoFar(new Date("2026-12-13T19:00:00Z"), "Asia/Karachi")).toEqual({
      from: "2026-12-14",
      to: "2026-12-14",
    });
    expect(weekSoFar(new Date("2026-12-07T09:00:00Z"), "UTC")).toEqual({
      from: "2026-12-07",
      to: "2026-12-07",
    });
  });
});
