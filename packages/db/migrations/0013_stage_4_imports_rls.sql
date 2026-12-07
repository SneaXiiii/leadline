-- Imports (task 4.4): everyone in the workspace can see them; admins and managers start and run
-- them (mirrors "imports.manage" in packages/core/src/permissions). Nobody deletes them: an
-- import's rows are what make undo possible. Hand-written: drizzle-kit can't express these.

alter table public.imports enable row level security;
--> statement-breakpoint
alter table public.imports force row level security;
--> statement-breakpoint
revoke all on public.imports from anon;
--> statement-breakpoint
revoke delete, truncate on public.imports from authenticated;
--> statement-breakpoint
create policy imports_select on public.imports for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy imports_insert on public.imports for insert to authenticated
  with check (app.role_in(workspace_id) in ('admin', 'manager') and created_by = auth.uid());
--> statement-breakpoint
create policy imports_update on public.imports for update to authenticated
  using (app.role_in(workspace_id) in ('admin', 'manager'))
  with check (app.role_in(workspace_id) in ('admin', 'manager'));
--> statement-breakpoint
alter table public.import_rows enable row level security;
--> statement-breakpoint
alter table public.import_rows force row level security;
--> statement-breakpoint
revoke all on public.import_rows from anon;
--> statement-breakpoint
revoke delete, truncate on public.import_rows from authenticated;
--> statement-breakpoint
create policy import_rows_select on public.import_rows for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy import_rows_insert on public.import_rows for insert to authenticated
  with check (app.role_in(workspace_id) in ('admin', 'manager') and created_by = auth.uid());
--> statement-breakpoint
create policy import_rows_update on public.import_rows for update to authenticated
  using (app.role_in(workspace_id) in ('admin', 'manager'))
  with check (app.role_in(workspace_id) in ('admin', 'manager'));
--> statement-breakpoint
-- Private bucket for uploaded sheets, up to 20 MB. Only the server reads and writes it, with the
-- service key.
insert into storage.buckets (id, name, public, file_size_limit)
values ('imports', 'imports', false, 20971520)
on conflict (id) do nothing;
