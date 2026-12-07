-- Faster owned-record policies (task 5.2). The first version called app.sees_owner() for every
-- row, so a member counting 5,000 contacts took ~280 ms. Here the caller's workspaces, roles and
-- team are worked out once per query (uncorrelated subqueries Postgres runs once and hashes) and
-- each row only checks membership in those sets. Same rules as app.sees_owner().

create function app.my_workspaces(as_role public.membership_role default null)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.memberships m
  where m.user_id = auth.uid() and (as_role is null or m.role = as_role)
$$;
--> statement-breakpoint
-- (workspace, person) for everyone who reports to the caller, where the caller is a manager.
create function app.my_team()
returns table (workspace_id uuid, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, m.user_id
  from public.memberships m
  join public.memberships me
    on me.workspace_id = m.workspace_id and me.user_id = auth.uid() and me.role = 'manager'
  where m.manager_id = auth.uid()
$$;
--> statement-breakpoint
revoke all on function app.my_workspaces(public.membership_role), app.my_team() from public;
--> statement-breakpoint
grant execute on function app.my_workspaces(public.membership_role), app.my_team() to authenticated;
--> statement-breakpoint
drop policy contacts_select on public.contacts;
--> statement-breakpoint
drop policy contacts_insert on public.contacts;
--> statement-breakpoint
drop policy contacts_update on public.contacts;
--> statement-breakpoint
create policy contacts_select on public.contacts for select to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy contacts_insert on public.contacts for insert to authenticated
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy contacts_update on public.contacts for update to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  )
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
drop policy leads_select on public.leads;
--> statement-breakpoint
drop policy leads_insert on public.leads;
--> statement-breakpoint
drop policy leads_update on public.leads;
--> statement-breakpoint
create policy leads_select on public.leads for select to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy leads_insert on public.leads for insert to authenticated
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy leads_update on public.leads for update to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  )
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
drop policy deals_select on public.deals;
--> statement-breakpoint
drop policy deals_insert on public.deals;
--> statement-breakpoint
drop policy deals_update on public.deals;
--> statement-breakpoint
create policy deals_select on public.deals for select to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy deals_insert on public.deals for insert to authenticated
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy deals_update on public.deals for update to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  )
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
drop policy cases_select on public.cases;
--> statement-breakpoint
drop policy cases_insert on public.cases;
--> statement-breakpoint
drop policy cases_update on public.cases;
--> statement-breakpoint
create policy cases_select on public.cases for select to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy cases_insert on public.cases for insert to authenticated
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
--> statement-breakpoint
create policy cases_update on public.cases for update to authenticated
  using (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  )
  with check (
    workspace_id in (select app.my_workspaces())
    and (
      workspace_id in (select app.my_workspaces('admin'))
      or owner_id = (select auth.uid())
      or (owner_id is null and workspace_id in (select app.my_workspaces('manager')))
      or (workspace_id, owner_id) in (select t.workspace_id, t.user_id from app.my_team() t)
    )
  );
