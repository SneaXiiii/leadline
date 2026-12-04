-- Task 3.7: trigram indexes so name and email search (substring and near-miss spellings) stays
-- fast. Full-text search on the timeline and transcripts uses the GIN indexes from 0007.

create index contacts_name_trgm_idx on public.contacts
  using gin ((lower(first_name || ' ' || last_name)) extensions.gin_trgm_ops);
--> statement-breakpoint
create index contacts_email_trgm_idx on public.contacts
  using gin (email_normalized extensions.gin_trgm_ops);
--> statement-breakpoint
create index accounts_name_trgm_idx on public.accounts
  using gin ((lower(name)) extensions.gin_trgm_ops);
--> statement-breakpoint
create index leads_name_trgm_idx on public.leads
  using gin ((lower(first_name || ' ' || last_name || ' ' || coalesce(company_name, ''))) extensions.gin_trgm_ops);
