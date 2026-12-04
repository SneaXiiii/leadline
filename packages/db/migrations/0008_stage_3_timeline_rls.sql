-- Stage 3: partitions for the timeline, append-only rules, row-level security, the callback
-- overlap rule and the attachments bucket. Hand-written: drizzle-kit can't express these.

create extension if not exists btree_gist with schema extensions;
--> statement-breakpoint
create extension if not exists pg_trgm with schema extensions;
--> statement-breakpoint
create extension if not exists unaccent with schema extensions;
--> statement-breakpoint

-- Monthly partitions of public.interactions live in their own schema, which nobody but the owner
-- can use: every read and write goes through the parent table and its row-level security.
create schema if not exists interaction_partitions;
--> statement-breakpoint
revoke all on schema interaction_partitions from public, anon, authenticated;
--> statement-breakpoint
create table interaction_partitions.interactions_default
  partition of public.interactions default;
--> statement-breakpoint
-- Creates the monthly partitions from `first_month` through `last_month` that don't exist yet.
-- Run it ahead of time for new months (docs/runbooks); rows outside them land in the default.
create function app.create_interaction_partitions(first_month date, last_month date)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  month date := date_trunc('month', first_month)::date;
  created integer := 0;
  name text;
begin
  while month <= last_month loop
    name := 'interactions_' || to_char(month, 'YYYY_MM');
    if to_regclass('interaction_partitions.' || name) is null then
      execute format(
        'create table interaction_partitions.%I partition of public.interactions
           for values from (%L) to (%L)',
        name, month::timestamptz, (month + interval '1 month')::timestamptz
      );
      created := created + 1;
    end if;
    month := (month + interval '1 month')::date;
  end loop;
  return created;
end;
$$;
--> statement-breakpoint
revoke all on function app.create_interaction_partitions(date, date) from public;
--> statement-breakpoint
select app.create_interaction_partitions('2024-01-01', '2029-12-01');
--> statement-breakpoint

-- Append-only: the timeline is a record of what happened. Corrections are new entries. Deleting
-- a whole workspace still cascades (those deletes run inside a foreign-key trigger).
create function app.refuse_timeline_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'Timeline entries can''t be changed or deleted. Add a new entry instead.'
    using errcode = '42501';
end;
$$;
--> statement-breakpoint
create trigger interactions_append_only before update or delete on public.interactions
  for each row execute function app.refuse_timeline_change();
--> statement-breakpoint
create trigger transcripts_append_only before update or delete on public.transcripts
  for each row execute function app.refuse_timeline_change();
--> statement-breakpoint
create trigger attachments_append_only before update or delete on public.attachments
  for each row execute function app.refuse_timeline_change();
--> statement-breakpoint

-- Row-level security, enabled and forced everywhere, as in 0002 and 0004.
alter table public.interactions enable row level security;
--> statement-breakpoint
alter table public.interactions force row level security;
--> statement-breakpoint
revoke all on public.interactions from anon;
--> statement-breakpoint
revoke update, delete, truncate on public.interactions from authenticated;
--> statement-breakpoint
create policy interactions_select on public.interactions for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy interactions_insert on public.interactions for insert to authenticated
  with check (app.is_member(workspace_id) and created_by = auth.uid());
--> statement-breakpoint

alter table public.attachments enable row level security;
--> statement-breakpoint
alter table public.attachments force row level security;
--> statement-breakpoint
revoke all on public.attachments from anon;
--> statement-breakpoint
revoke update, delete, truncate on public.attachments from authenticated;
--> statement-breakpoint
create policy attachments_select on public.attachments for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy attachments_insert on public.attachments for insert to authenticated
  with check (app.is_member(workspace_id) and created_by = auth.uid());
--> statement-breakpoint

alter table public.transcripts enable row level security;
--> statement-breakpoint
alter table public.transcripts force row level security;
--> statement-breakpoint
revoke all on public.transcripts from anon;
--> statement-breakpoint
revoke update, delete, truncate on public.transcripts from authenticated;
--> statement-breakpoint
create policy transcripts_select on public.transcripts for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy transcripts_insert on public.transcripts for insert to authenticated
  with check (app.is_member(workspace_id) and created_by = auth.uid());
--> statement-breakpoint

-- Tasks: members read, create and update them; nobody deletes (cancel or archive instead).
alter table public.tasks enable row level security;
--> statement-breakpoint
alter table public.tasks force row level security;
--> statement-breakpoint
revoke all on public.tasks from anon;
--> statement-breakpoint
revoke delete, truncate on public.tasks from authenticated;
--> statement-breakpoint
create policy tasks_select on public.tasks for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy tasks_insert on public.tasks for insert to authenticated
  with check (app.is_member(workspace_id));
--> statement-breakpoint
create policy tasks_update on public.tasks for update to authenticated
  using (app.is_member(workspace_id)) with check (app.is_member(workspace_id));
--> statement-breakpoint

-- The outbox: people's actions add events; only the relay (the table owner) reads them.
alter table public.outbox_events enable row level security;
--> statement-breakpoint
alter table public.outbox_events force row level security;
--> statement-breakpoint
revoke all on public.outbox_events from anon;
--> statement-breakpoint
revoke select, update, delete, truncate on public.outbox_events from authenticated;
--> statement-breakpoint
create policy outbox_events_insert on public.outbox_events for insert to authenticated
  with check (app.is_member(workspace_id) and created_by = auth.uid());
--> statement-breakpoint

-- Two open callbacks with the same person can't overlap in time.
alter table public.tasks add constraint tasks_callbacks_dont_overlap
  exclude using gist (
    workspace_id with =,
    contact_id with =,
    tstzrange(due_at, ends_at) with &&
  ) where (kind = 'callback' and status = 'open' and archived_at is null);
--> statement-breakpoint

-- Private bucket for attachments. The server reads and writes it with the service key and hands
-- people short-lived signed URLs, so no storage policies are needed for signed-in users.
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do nothing;
