-- Recently viewed records (task 3.8) are personal: a person reads and writes only their own rows,
-- and only in a workspace they belong to. Deleting is allowed: it's a preference, not a business
-- record.

alter table public.record_views enable row level security;
--> statement-breakpoint
alter table public.record_views force row level security;
--> statement-breakpoint
revoke all on public.record_views from anon;
--> statement-breakpoint
create policy record_views_select on public.record_views for select to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy record_views_insert on public.record_views for insert to authenticated
  with check (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy record_views_update on public.record_views for update to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id))
  with check (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
create policy record_views_delete on public.record_views for delete to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
revoke truncate on public.record_views from authenticated;
