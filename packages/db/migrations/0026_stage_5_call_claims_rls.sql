-- Call claims (task 5.6). Everyone in a workspace sees who is calling which lead, so the queue
-- skips leads someone else holds and a lead's page can say "Sara is calling". A person claims
-- only for themselves, and only a lead they can see (the subquery runs under their own lead
-- policies, task 5.2). Taking over someone's claim is an update, allowed to any member: the
-- service does it only once the claim has run out, timed by its clock (tests move the clock, so
-- the database's now() can't decide). People release only their own claims. Deleting is allowed:
-- a claim is working state, not a business record.

alter table public.call_claims enable row level security;
--> statement-breakpoint
alter table public.call_claims force row level security;
--> statement-breakpoint
revoke all on public.call_claims from anon;
--> statement-breakpoint
create policy call_claims_select on public.call_claims for select to authenticated
  using (app.is_member(workspace_id));
--> statement-breakpoint
create policy call_claims_insert on public.call_claims for insert to authenticated
  with check (
    user_id = auth.uid()
    and app.is_member(workspace_id)
    and exists (select 1 from public.leads l where l.id = lead_id)
  );
--> statement-breakpoint
create policy call_claims_update on public.call_claims for update to authenticated
  using (app.is_member(workspace_id))
  with check (
    user_id = auth.uid()
    and app.is_member(workspace_id)
    and exists (select 1 from public.leads l where l.id = lead_id)
  );
--> statement-breakpoint
create policy call_claims_delete on public.call_claims for delete to authenticated
  using (user_id = auth.uid() and app.is_member(workspace_id));
--> statement-breakpoint
revoke truncate on public.call_claims from authenticated;
