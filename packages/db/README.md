# @leadline/db

Drizzle schema, SQL migrations, row-level security policies and the seed. This is the only
package that talks to Postgres.

## Migrations

- `packages/db/migrations/` holds every migration, in the order recorded in `meta/_journal.json`.
- Generated: change `src/schema.ts`, then `pnpm db:generate`.
- Hand-written SQL (RLS policies, triggers, partitions, extensions):
  `pnpm --filter @leadline/db exec drizzle-kit generate --custom --name <name>`, then write the SQL.
- `pnpm db:reset` wipes the local database (`supabase db reset`) and applies every migration.
- Forward-only: never edit a migration that has been applied. Add a new one.
