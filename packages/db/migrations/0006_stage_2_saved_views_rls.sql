-- Saved views (task 2.5) are personal: a person reads, saves, renames and deletes only their own,
-- and only in a workspace they belong to. Deleting is allowed: a view is a preference, not a
-- business record.

alter table public.saved_views enable row level security;
--> statement-breakpoint
alter table public.saved_views force row level security;
--> statement-breakpoint
revoke all on public.saved_views from anon;
--> statement-breakpoint
create policy saved_views_select on public.saved_views for select to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy saved_views_insert on public.saved_views for insert to authenticated
  with check (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy saved_views_update on public.saved_views for update to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id))
  with check (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy saved_views_delete on public.saved_views for delete to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
revoke truncate on public.saved_views from authenticated;
