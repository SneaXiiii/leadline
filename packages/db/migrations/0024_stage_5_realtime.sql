-- Live updates and presence (task 5.5). Hand-written: drizzle-kit can't express these.
--
-- 1. Changes to the five record tables go out through Supabase Realtime. Realtime checks each
--    change against the subscriber's own row-level security, so people only hear about records
--    they can see (task 5.2).
-- 2. "Who's viewing" uses a private Realtime channel per record, named record:<type>:<id>.
--    Realtime authorizes private channels through policies on realtime.messages: a person may
--    join and announce themselves only on the channel of a record they can see.

alter publication supabase_realtime
  add table public.contacts, public.accounts, public.leads, public.deals, public.cases;
--> statement-breakpoint
-- True if the caller can see the record a channel is named after. Security invoker on purpose:
-- the lookups run under the caller's own row-level security, so this follows the 5.2 rules.
create function app.sees_topic(topic text) returns boolean
language plpgsql stable security invoker set search_path = '' as $$
declare
  kind text := split_part(topic, ':', 2);
  record_id uuid;
begin
  if split_part(topic, ':', 1) <> 'record' or split_part(topic, ':', 4) <> '' then
    return false;
  end if;
  begin
    record_id := split_part(topic, ':', 3)::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  return case kind
    when 'contact' then exists (select 1 from public.contacts where id = record_id)
    when 'account' then exists (select 1 from public.accounts where id = record_id)
    when 'lead' then exists (select 1 from public.leads where id = record_id)
    when 'deal' then exists (select 1 from public.deals where id = record_id)
    when 'case' then exists (select 1 from public.cases where id = record_id)
    else false
  end;
end
$$;
--> statement-breakpoint
revoke execute on function app.sees_topic(text) from public;
--> statement-breakpoint
grant execute on function app.sees_topic(text) to authenticated;
--> statement-breakpoint
create policy record_presence_receive on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'presence' and app.sees_topic(realtime.topic()));
--> statement-breakpoint
create policy record_presence_send on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension = 'presence' and app.sees_topic(realtime.topic()));
