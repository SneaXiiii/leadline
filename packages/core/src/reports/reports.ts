import { schema, type Db, type LeadStatus } from "@leadline/db";
import { sql } from "drizzle-orm";
import { assertCan } from "../permissions/permissions.ts";
import { systemClock, type Clock } from "../providers/clock.ts";
import { asActor } from "../records/shared.ts";
import { INTERACTION_TYPES, type InteractionTypeName } from "../schemas/timeline.ts";
import { instantToZoned } from "../tasks/zoned-time.ts";
import type { Member } from "../workspaces/membership.ts";

const { leadStatus } = schema;

export interface DealStageCount {
  stageId: string;
  name: string;
  kind: "open" | "won" | "lost";
  deals: number;
}

export interface PipelineReport {
  pipelineId: string;
  name: string;
  stages: DealStageCount[];
}

export interface PersonActivity {
  /** Null for entries whose author's account was deleted. */
  userId: string | null;
  name: string;
  byType: Record<InteractionTypeName, number>;
  total: number;
}

export interface Reports {
  /** Monday of this week and today, as local dates in the workspace's timezone. */
  week: { from: string; to: string };
  leadsByStatus: { status: LeadStatus; leads: number }[];
  dealsByStage: PipelineReport[];
  /** Everyone on the team (most active first), plus former members who logged something. */
  activityThisWeek: PersonActivity[];
  openCasesByStatus: { statusId: string; name: string; cases: number }[];
}

const DAY_MS = 86_400_000;

/** Monday to today, in `zone`: the dates "this week" covers so far. */
export function weekSoFar(now: Date, zone: string): { from: string; to: string } {
  const to = instantToZoned(now, zone).slice(0, 10);
  const today = new Date(`${to}T00:00:00Z`);
  const sinceMonday = (today.getUTCDay() + 6) % 7;
  const from = new Date(today.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
  return { from, to };
}

const noActivity = (): Record<InteractionTypeName, number> =>
  Object.fromEntries(INTERACTION_TYPES.map((type) => [type, 0])) as Record<
    InteractionTypeName,
    number
  >;

/**
 * The reports page (task 6.5): leads by status, deals by stage, timeline activity per person this
 * week, and open cases by status. Read from the report_* views under the reader's row-level
 * security, so each person's numbers cover the records they can see.
 */
export async function getReports(
  db: Db,
  actor: Member,
  deps: Partial<{ clock: Clock }> = {},
): Promise<Reports> {
  assertCan(actor, "records.read");
  const week = weekSoFar((deps.clock ?? systemClock).now(), actor.workspaceTimezone);
  const ws = actor.workspaceId;

  return asActor(db, actor, async (tx) => {
    const leadRows = await tx.execute<{ status: LeadStatus; leads: number }>(sql`
      select status, leads from public.report_leads_by_status where workspace_id = ${ws}`);
    const leadCounts = new Map(leadRows.map((r) => [r.status, r.leads]));
    const leadsByStatus = leadStatus.enumValues.map((status) => ({
      status,
      leads: leadCounts.get(status) ?? 0,
    }));

    const stageRows = await tx.execute<{
      pipeline_id: string;
      pipeline_name: string;
      stage_id: string;
      stage_name: string;
      stage_kind: DealStageCount["kind"];
      deals: number;
    }>(sql`
      select pipeline_id, pipeline_name, stage_id, stage_name, stage_kind, deals
      from public.report_deals_by_stage
      where workspace_id = ${ws}
      order by pipeline_position, pipeline_name, stage_position, stage_name`);
    const pipelines = new Map<string, PipelineReport>();
    for (const row of stageRows) {
      let pipeline = pipelines.get(row.pipeline_id);
      if (!pipeline) {
        pipeline = { pipelineId: row.pipeline_id, name: row.pipeline_name, stages: [] };
        pipelines.set(row.pipeline_id, pipeline);
      }
      pipeline.stages.push({
        stageId: row.stage_id,
        name: row.stage_name,
        kind: row.stage_kind,
        deals: row.deals,
      });
    }

    // The team first, so people with nothing logged yet still show, then the week's authors.
    const team = await tx.execute<{ user_id: string; name: string }>(sql`
      select u.id as user_id, coalesce(nullif(btrim(u.full_name), ''), u.email) as name
      from public.memberships m
      join public.users u on u.id = m.user_id
      where m.workspace_id = ${ws}`);
    const activityRows = await tx.execute<{
      user_id: string | null;
      name: string | null;
      type: InteractionTypeName;
      entries: number;
    }>(sql`
      select r.user_id, coalesce(nullif(btrim(u.full_name), ''), u.email) as name, r.type,
        sum(r.entries)::integer as entries
      from public.report_activity_by_day r
      left join public.users u on u.id = r.user_id
      where r.workspace_id = ${ws} and r.day between ${week.from}::date and ${week.to}::date
      group by r.user_id, u.full_name, u.email, r.type`);
    const people = new Map<string | null, PersonActivity>();
    const person = (userId: string | null, name: string | null) => {
      let found = people.get(userId);
      if (!found) {
        found = { userId, name: name ?? "Former team member", byType: noActivity(), total: 0 };
        people.set(userId, found);
      }
      return found;
    };
    for (const member of team) person(member.user_id, member.name);
    for (const row of activityRows) {
      const entry = person(row.user_id, row.name);
      entry.byType[row.type] += row.entries;
      entry.total += row.entries;
    }
    const activityThisWeek = [...people.values()].sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name),
    );

    const caseRows = await tx.execute<{ status_id: string; status_name: string; cases: number }>(
      sql`
        select status_id, status_name, cases from public.report_open_cases_by_status
        where workspace_id = ${ws}
        order by status_position, status_name`,
    );
    const openCasesByStatus = caseRows.map((r) => ({
      statusId: r.status_id,
      name: r.status_name,
      cases: r.cases,
    }));

    return {
      week,
      leadsByStatus,
      dealsByStage: [...pipelines.values()],
      activityThisWeek,
      openCasesByStatus,
    };
  });
}
