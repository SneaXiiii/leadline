-- Stage 2 row-level security. Same pattern as 0002: policies for `authenticated`, nothing for
-- anon, RLS enabled and forced everywhere.
--
-- Records (accounts, contacts, leads, deals, cases): any member of the workspace reads, creates
-- and updates them (task 5.2 narrows this per role). Nobody deletes: archiving sets archived_at.
-- Hiding archived rows is the services' job (notArchived() in src/archive.ts): an RLS filter on
-- archived_at would also refuse the UPDATE that archives a row.
-- Settings (pipelines, stages, case statuses and priorities, custom fields): members read,
-- archived ones included so old records still show their stage; only admins write.
-- Consents: members read and record them.

alter table public.accounts enable row level security;
--> statement-breakpoint
alter table public.accounts force row level security;
--> statement-breakpoint
revoke all on public.accounts from anon;
--> statement-breakpoint
alter table public.contacts enable row level security;
--> statement-breakpoint
alter table public.contacts force row level security;
--> statement-breakpoint
revoke all on public.contacts from anon;
--> statement-breakpoint
alter table public.leads enable row level security;
--> statement-breakpoint
alter table public.leads force row level security;
--> statement-breakpoint
revoke all on public.leads from anon;
--> statement-breakpoint
alter table public.deals enable row level security;
--> statement-breakpoint
alter table public.deals force row level security;
--> statement-breakpoint
revoke all on public.deals from anon;
--> statement-breakpoint
alter table public.cases enable row level security;
--> statement-breakpoint
alter table public.cases force row level security;
--> statement-breakpoint
revoke all on public.cases from anon;
--> statement-breakpoint
alter table public.pipelines enable row level security;
--> statement-breakpoint
alter table public.pipelines force row level security;
--> statement-breakpoint
revoke all on public.pipelines from anon;
--> statement-breakpoint
alter table public.pipeline_stages enable row level security;
--> statement-breakpoint
alter table public.pipeline_stages force row level security;
--> statement-breakpoint
revoke all on public.pipeline_stages from anon;
--> statement-breakpoint
alter table public.case_statuses enable row level security;
--> statement-breakpoint
alter table public.case_statuses force row level security;
--> statement-breakpoint
revoke all on public.case_statuses from anon;
--> statement-breakpoint
alter table public.case_priorities enable row level security;
--> statement-breakpoint
alter table public.case_priorities force row level security;
--> statement-breakpoint
revoke all on public.case_priorities from anon;
--> statement-breakpoint
alter table public.field_definitions enable row level security;
--> statement-breakpoint
alter table public.field_definitions force row level security;
--> statement-breakpoint
revoke all on public.field_definitions from anon;
--> statement-breakpoint
alter table public.consents enable row level security;
--> statement-breakpoint
alter table public.consents force row level security;
--> statement-breakpoint
revoke all on public.consents from anon;
--> statement-breakpoint
create policy accounts_select on public.accounts for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy accounts_insert on public.accounts for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy accounts_update on public.accounts for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint
revoke delete, truncate on public.accounts from authenticated;
--> statement-breakpoint
create policy contacts_select on public.contacts for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy contacts_insert on public.contacts for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy contacts_update on public.contacts for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint
revoke delete, truncate on public.contacts from authenticated;
--> statement-breakpoint
create policy leads_select on public.leads for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy leads_insert on public.leads for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy leads_update on public.leads for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint
revoke delete, truncate on public.leads from authenticated;
--> statement-breakpoint
create policy deals_select on public.deals for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy deals_insert on public.deals for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy deals_update on public.deals for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint
revoke delete, truncate on public.deals from authenticated;
--> statement-breakpoint
create policy cases_select on public.cases for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy cases_insert on public.cases for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy cases_update on public.cases for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint
revoke delete, truncate on public.cases from authenticated;
--> statement-breakpoint
create policy pipelines_select on public.pipelines for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy pipelines_admin_write on public.pipelines for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
revoke delete, truncate on public.pipelines from authenticated;
--> statement-breakpoint
create policy pipeline_stages_select on public.pipeline_stages for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy pipeline_stages_admin_write on public.pipeline_stages for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
revoke delete, truncate on public.pipeline_stages from authenticated;
--> statement-breakpoint
create policy case_statuses_select on public.case_statuses for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy case_statuses_admin_write on public.case_statuses for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
revoke delete, truncate on public.case_statuses from authenticated;
--> statement-breakpoint
create policy case_priorities_select on public.case_priorities for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy case_priorities_admin_write on public.case_priorities for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
revoke delete, truncate on public.case_priorities from authenticated;
--> statement-breakpoint
create policy field_definitions_select on public.field_definitions for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy field_definitions_admin_write on public.field_definitions for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
revoke delete, truncate on public.field_definitions from authenticated;
--> statement-breakpoint
create policy consents_select on public.consents for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy consents_insert on public.consents for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy consents_update on public.consents for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
