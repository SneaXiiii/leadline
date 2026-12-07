-- Who sees what (task 5.2), mirrored by the services. Admins see everything. Members see the
-- contacts, leads, deals and cases they own. Managers see theirs, their team's (members whose
-- manager_id is them) and records nobody owns. Companies stay visible to everyone (shared
-- reference data). Timeline entries, their files and transcripts, consents and tasks follow the
-- records they're about. Hand-written: drizzle-kit can't express these.

create function app.sees_owner(ws uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    case app.role_in(ws)
      when 'admin' then true
      when 'manager' then owner is null
        or owner = auth.uid()
        or exists (
          select 1 from public.memberships m
          where m.workspace_id = ws and m.user_id = owner and m.manager_id = auth.uid()
        )
      when 'member' then owner = auth.uid()
    end,
    false
  )
$$;
--> statement-breakpoint
-- True if the caller can see any of the owned records an entry or task is filed under, or if it
-- is filed under none of them (a company-only entry).
create function app.sees_records(ws uuid, contact uuid, lead uuid, deal uuid, kase uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select app.role_in(ws) = 'admin'
    or (contact is null and lead is null and deal is null and kase is null)
    or exists (select 1 from public.contacts c
               where c.id = contact and c.workspace_id = ws and app.sees_owner(ws, c.owner_id))
    or exists (select 1 from public.leads l
               where l.id = lead and l.workspace_id = ws and app.sees_owner(ws, l.owner_id))
    or exists (select 1 from public.deals d
               where d.id = deal and d.workspace_id = ws and app.sees_owner(ws, d.owner_id))
    or exists (select 1 from public.cases k
               where k.id = kase and k.workspace_id = ws and app.sees_owner(ws, k.owner_id))
$$;
--> statement-breakpoint
create function app.sees_interaction(ws uuid, interaction uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.interactions i
    where i.id = interaction and i.workspace_id = ws
      and app.sees_records(ws, i.contact_id, i.lead_id, i.deal_id, i.case_id)
  )
$$;
--> statement-breakpoint
-- Import matching must find a person even when the importer can't see them, or a manager's
-- import would duplicate another team's leads: these are the matches the caller can't see.
create function app.unseen_matches(ws uuid, target text, emails text[], phones text[])
returns table (id uuid, email_normalized text, phone_e164 text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.role_in(ws) is null then
    return;
  end if;
  if target = 'lead' then
    return query
      select l.id, l.email_normalized, l.phone_e164, l.created_at from public.leads l
      where l.workspace_id = ws and l.archived_at is null
        and (l.email_normalized = any(emails) or l.phone_e164 = any(phones))
        and not app.sees_owner(ws, l.owner_id);
  else
    return query
      select c.id, c.email_normalized, c.phone_e164, c.created_at from public.contacts c
      where c.workspace_id = ws and c.archived_at is null
        and (c.email_normalized = any(emails) or c.phone_e164 = any(phones))
        and not app.sees_owner(ws, c.owner_id);
  end if;
end
$$;
--> statement-breakpoint
revoke all on function app.sees_owner(uuid, uuid), app.sees_records(uuid, uuid, uuid, uuid, uuid),
  app.sees_interaction(uuid, uuid), app.unseen_matches(uuid, text, text[], text[]) from public;
--> statement-breakpoint
grant execute on function app.sees_owner(uuid, uuid), app.sees_records(uuid, uuid, uuid, uuid, uuid),
  app.sees_interaction(uuid, uuid), app.unseen_matches(uuid, text, text[], text[]) to authenticated;
--> statement-breakpoint

-- Owned records.
drop policy contacts_select on public.contacts;
--> statement-breakpoint
drop policy contacts_insert on public.contacts;
--> statement-breakpoint
drop policy contacts_update on public.contacts;
--> statement-breakpoint
create policy contacts_select on public.contacts for select to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy contacts_insert on public.contacts for insert to authenticated
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy contacts_update on public.contacts for update to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id))
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
drop policy leads_select on public.leads;
--> statement-breakpoint
drop policy leads_insert on public.leads;
--> statement-breakpoint
drop policy leads_update on public.leads;
--> statement-breakpoint
create policy leads_select on public.leads for select to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy leads_insert on public.leads for insert to authenticated
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy leads_update on public.leads for update to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id))
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
drop policy deals_select on public.deals;
--> statement-breakpoint
drop policy deals_insert on public.deals;
--> statement-breakpoint
drop policy deals_update on public.deals;
--> statement-breakpoint
create policy deals_select on public.deals for select to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy deals_insert on public.deals for insert to authenticated
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy deals_update on public.deals for update to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id))
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
drop policy cases_select on public.cases;
--> statement-breakpoint
drop policy cases_insert on public.cases;
--> statement-breakpoint
drop policy cases_update on public.cases;
--> statement-breakpoint
create policy cases_select on public.cases for select to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy cases_insert on public.cases for insert to authenticated
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint
create policy cases_update on public.cases for update to authenticated
  using (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id))
  with check (app.is_member(workspace_id) and app.sees_owner(workspace_id, owner_id));
--> statement-breakpoint

-- The timeline and what hangs off it.
drop policy interactions_select on public.interactions;
--> statement-breakpoint
drop policy interactions_insert on public.interactions;
--> statement-breakpoint
create policy interactions_select on public.interactions for select to authenticated
  using (
    app.is_member(workspace_id)
    and app.sees_records(workspace_id, contact_id, lead_id, deal_id, case_id)
  );
--> statement-breakpoint
create policy interactions_insert on public.interactions for insert to authenticated
  with check (
    app.is_member(workspace_id) and created_by = auth.uid()
    and app.sees_records(workspace_id, contact_id, lead_id, deal_id, case_id)
  );
--> statement-breakpoint
drop policy attachments_select on public.attachments;
--> statement-breakpoint
create policy attachments_select on public.attachments for select to authenticated
  using (app.is_member(workspace_id) and app.sees_interaction(workspace_id, interaction_id));
--> statement-breakpoint
drop policy transcripts_select on public.transcripts;
--> statement-breakpoint
create policy transcripts_select on public.transcripts for select to authenticated
  using (app.is_member(workspace_id) and app.sees_interaction(workspace_id, interaction_id));
--> statement-breakpoint
drop policy consents_select on public.consents;
--> statement-breakpoint
drop policy consents_update on public.consents;
--> statement-breakpoint
create policy consents_select on public.consents for select to authenticated
  using (app.is_member(workspace_id) and app.sees_records(workspace_id, contact_id, null, null, null));
--> statement-breakpoint
create policy consents_update on public.consents for update to authenticated
  using (app.is_member(workspace_id) and app.sees_records(workspace_id, contact_id, null, null, null))
  with check (app.is_member(workspace_id));
--> statement-breakpoint

-- Tasks: yours (created or assigned), your team's, or about a record you can see.
drop policy tasks_select on public.tasks;
--> statement-breakpoint
drop policy tasks_update on public.tasks;
--> statement-breakpoint
create policy tasks_select on public.tasks for select to authenticated
  using (
    app.is_member(workspace_id) and (
      created_by = auth.uid()
      or app.sees_owner(workspace_id, assigned_to)
      or (num_nonnulls(contact_id, lead_id, deal_id, case_id) > 0
          and app.sees_records(workspace_id, contact_id, lead_id, deal_id, case_id))
    )
  );
--> statement-breakpoint
create policy tasks_update on public.tasks for update to authenticated
  using (
    app.is_member(workspace_id) and (
      created_by = auth.uid()
      or app.sees_owner(workspace_id, assigned_to)
      or (num_nonnulls(contact_id, lead_id, deal_id, case_id) > 0
          and app.sees_records(workspace_id, contact_id, lead_id, deal_id, case_id))
    )
  )
  with check (app.is_member(workspace_id));
