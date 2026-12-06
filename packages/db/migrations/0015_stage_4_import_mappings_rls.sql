-- Saved import mappings (task 4.5): everyone in the workspace can read them; admins and managers,
-- who run imports, save and change them (mirrors "imports.manage"). Hand-written: drizzle-kit
-- can't express these.

alter table public.import_mappings enable row level security;
--> statement-breakpoint
alter table public.import_mappings force row level security;
--> statement-breakpoint
revoke all on public.import_mappings from anon;
--> statement-breakpoint
revoke delete, truncate on public.import_mappings from authenticated;
--> statement-breakpoint
create policy import_mappings_select on public.import_mappings for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy import_mappings_insert on public.import_mappings for insert to authenticated
  with check (app.role_in(workspace_id) in ('admin', 'manager') and created_by = auth.uid());
--> statement-breakpoint
create policy import_mappings_update on public.import_mappings for update to authenticated
  using (app.role_in(workspace_id) in ('admin', 'manager'))
  with check (app.role_in(workspace_id) in ('admin', 'manager'));
