-- Checking an import again (task 4.6) replaces its rows, so admins and managers may delete the
-- rows of an import that hasn't run. Once it has run, its rows are what make undo possible, and
-- nobody deletes them. Hand-written: drizzle-kit can't express these.

grant delete on public.import_rows to authenticated;
--> statement-breakpoint
create policy import_rows_delete on public.import_rows for delete to authenticated
  using (
    app.role_in(workspace_id) in ('admin', 'manager')
    and exists (
      select 1 from public.imports i
      where i.id = import_rows.import_id
        and i.workspace_id = import_rows.workspace_id
        and i.status in ('uploaded', 'ready')
    )
  );
