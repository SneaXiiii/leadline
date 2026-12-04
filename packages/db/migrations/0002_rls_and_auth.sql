-- Row-level security for Stage 1, and Supabase Auth -> public.users sync.
--
-- The app runs each signed-in request in a transaction as the `authenticated` role with the
-- user's id in request.jwt.claims (see withUser in src/rls.ts), so auth.uid() and these policies
-- apply to app queries as well as to Supabase's data API. `anon` gets no policies, so it sees
-- nothing. The table owner (postgres) bypasses RLS: only trusted system code connects as it.

create schema if not exists app;
--> statement-breakpoint
grant usage on schema app to authenticated;
--> statement-breakpoint

-- Profiles follow Supabase Auth accounts.
create function app.sync_user_from_auth() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, email, full_name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do update set email = excluded.email, updated_at = now();
  return new;
end;
$$;
--> statement-breakpoint
create trigger sync_user_on_insert after insert on auth.users
for each row execute function app.sync_user_from_auth();
--> statement-breakpoint
create trigger sync_user_on_email_change after update of email on auth.users
for each row when (old.email is distinct from new.email) execute function app.sync_user_from_auth();
--> statement-breakpoint

-- Membership checks. SECURITY DEFINER so policies on memberships don't recurse into themselves.
create function app.role_in(ws uuid) returns public.membership_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m where m.workspace_id = ws and m.user_id = auth.uid()
$$;
--> statement-breakpoint
create function app.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m where m.workspace_id = ws and m.user_id = auth.uid()
  )
$$;
--> statement-breakpoint
create function app.shares_workspace(other_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.workspace_id = mine.workspace_id
    where mine.user_id = auth.uid() and theirs.user_id = other_user
  )
$$;
--> statement-breakpoint
revoke all on function app.role_in(uuid), app.is_member(uuid), app.shares_workspace(uuid) from public;
--> statement-breakpoint
grant execute on function app.role_in(uuid), app.is_member(uuid), app.shares_workspace(uuid) to authenticated;
--> statement-breakpoint
revoke all on function app.sync_user_from_auth() from public;
--> statement-breakpoint

-- Every table: RLS enabled and forced; nothing for anon.
alter table public.users enable row level security;
--> statement-breakpoint
alter table public.users force row level security;
--> statement-breakpoint
alter table public.workspaces enable row level security;
--> statement-breakpoint
alter table public.workspaces force row level security;
--> statement-breakpoint
alter table public.memberships enable row level security;
--> statement-breakpoint
alter table public.memberships force row level security;
--> statement-breakpoint
alter table public.invitations enable row level security;
--> statement-breakpoint
alter table public.invitations force row level security;
--> statement-breakpoint
alter table public.audit_log enable row level security;
--> statement-breakpoint
alter table public.audit_log force row level security;
--> statement-breakpoint
revoke all on public.users, public.workspaces, public.memberships, public.invitations, public.audit_log from anon;
--> statement-breakpoint

-- users: yourself, and people who share a workspace with you. You edit only your own profile.
create policy users_select on public.users for select to authenticated
  using (id = auth.uid() or app.shares_workspace(id));
--> statement-breakpoint
create policy users_update_self on public.users for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
--> statement-breakpoint

-- workspaces: members read; admins edit. Creating one is a system action (first-run setup).
create policy workspaces_select on public.workspaces for select to authenticated
  using (app.is_member(id));
--> statement-breakpoint
create policy workspaces_update on public.workspaces for update to authenticated
  using (app.role_in(id) = 'admin') with check (app.role_in(id) = 'admin');
--> statement-breakpoint

-- memberships: members see their workspace's team; admins add, change and remove.
create policy memberships_select on public.memberships for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy memberships_insert on public.memberships for insert to authenticated
  with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
create policy memberships_update on public.memberships for update to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint
create policy memberships_delete on public.memberships for delete to authenticated
  using (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint

-- invitations: admins only.
create policy invitations_admin on public.invitations for all to authenticated
  using (app.role_in(workspace_id) = 'admin') with check (app.role_in(workspace_id) = 'admin');
--> statement-breakpoint

-- audit_log: admins and managers read; any member appends entries as themselves; nobody edits.
create policy audit_log_select on public.audit_log for select to authenticated
  using (app.role_in(workspace_id) in ('admin', 'manager'));
--> statement-breakpoint
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check (app.is_member(workspace_id) and actor_id = auth.uid());
--> statement-breakpoint
revoke update, delete, truncate on public.audit_log from authenticated;
