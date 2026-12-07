-- Record history (task 5.7). Until now only admins and managers read the audit log. A record's
-- own history (who changed which field, and undo) belongs to everyone who can see the record, so
-- people may also read audit entries about a contact, company, lead, deal or case they can see.
-- Entries about the workspace itself (members, roles, invitations, settings) stay with admins and
-- managers. Policies are permissive, so this adds to audit_log_select.

-- True if the caller can see this record. Security invoker on purpose: the lookups run under the
-- caller's own row-level security, so this follows the task 5.2 rules.
create function app.sees_entity(kind text, entity uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select case kind
    when 'contact' then exists (select 1 from public.contacts where id = entity)
    when 'account' then exists (select 1 from public.accounts where id = entity)
    when 'lead' then exists (select 1 from public.leads where id = entity)
    when 'deal' then exists (select 1 from public.deals where id = entity)
    when 'case' then exists (select 1 from public.cases where id = entity)
    else false
  end
$$;
--> statement-breakpoint
revoke execute on function app.sees_entity(text, uuid) from public;
--> statement-breakpoint
grant execute on function app.sees_entity(text, uuid) to authenticated;
--> statement-breakpoint
create policy audit_log_select_records on public.audit_log for select to authenticated
  using (
    entity_id is not null
    and app.is_member(workspace_id)
    and app.sees_entity(entity_type, entity_id)
  );
