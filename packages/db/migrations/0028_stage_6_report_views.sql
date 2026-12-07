-- Reports (task 6.5): plain views over the records, read by packages/core/src/reports.
-- security_invoker on every view, so the reader's own row-level security applies to the tables
-- underneath: a member's report counts only the records they can see (task 5.2). Archived
-- records (deleted, merged) are left out, as in the lists.

-- Leads by status, the stages a lead moves through: new, contacted, qualified, unqualified,
-- converted. Statuses with no leads have no row; the service fills in zeros.
create view public.report_leads_by_status with (security_invoker = true) as
  select workspace_id, status, count(*)::integer as leads
  from public.leads
  where archived_at is null
  group by workspace_id, status;
--> statement-breakpoint

-- Deals by pipeline stage, every stage included (zero when empty), in pipeline order.
create view public.report_deals_by_stage with (security_invoker = true) as
  select
    s.workspace_id,
    p.id as pipeline_id,
    p.name as pipeline_name,
    p.position as pipeline_position,
    s.id as stage_id,
    s.name as stage_name,
    s.position as stage_position,
    s.kind as stage_kind,
    count(d.id)::integer as deals
  from public.pipeline_stages s
  join public.pipelines p on p.id = s.pipeline_id and p.workspace_id = s.workspace_id
  left join public.deals d
    on d.stage_id = s.id and d.workspace_id = s.workspace_id and d.archived_at is null
  where s.archived_at is null and p.archived_at is null
  group by s.workspace_id, p.id, p.name, p.position, s.id, s.name, s.position, s.kind;
--> statement-breakpoint

-- Open cases by status: every status of the "open" kind, zero when empty, in the admin's order.
create view public.report_open_cases_by_status with (security_invoker = true) as
  select
    st.workspace_id,
    st.id as status_id,
    st.name as status_name,
    st.position as status_position,
    count(c.id)::integer as cases
  from public.case_statuses st
  left join public.cases c
    on c.status_id = st.id and c.workspace_id = st.workspace_id and c.archived_at is null
  where st.archived_at is null and st.kind = 'open'
  group by st.workspace_id, st.id, st.name, st.position;
--> statement-breakpoint

-- Timeline entries per author, type and day. The day is the workspace's local date, so "this
-- week" starts on Monday where the team is, not in UTC. The service sums a week's days.
create view public.report_activity_by_day with (security_invoker = true) as
  select
    i.workspace_id,
    i.created_by as user_id,
    i.type,
    (i.occurred_at at time zone w.timezone)::date as day,
    count(*)::integer as entries
  from public.interactions i
  join public.workspaces w on w.id = i.workspace_id
  group by i.workspace_id, i.created_by, i.type, (i.occurred_at at time zone w.timezone)::date;
--> statement-breakpoint

-- Read-only, and only for signed-in people (Supabase grants new relations to anon by default).
revoke all on public.report_leads_by_status, public.report_deals_by_stage,
  public.report_open_cases_by_status, public.report_activity_by_day from anon, authenticated;
--> statement-breakpoint
grant select on public.report_leads_by_status, public.report_deals_by_stage,
  public.report_open_cases_by_status, public.report_activity_by_day to authenticated;
