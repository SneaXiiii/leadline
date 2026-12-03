import { test } from "@leadline/testing/db";
import { sql } from "drizzle-orm";
import { expect } from "vitest";

// Stage 1 gate: every table has row-level security enabled (and forced) and at least one policy.
test("every table in public has RLS enabled, forced, and at least one policy", async ({ db }) => {
  const rows = await db.execute<{
    table: string;
    enabled: boolean;
    forced: boolean;
    policies: number;
  }>(sql`
    select c.relname as table,
           c.relrowsecurity as enabled,
           c.relforcerowsecurity as forced,
           (select count(*)::int from pg_policies p
             where p.schemaname = 'public' and p.tablename = c.relname) as policies
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by c.relname
  `);
  expect(rows.length).toBeGreaterThan(0);
  const unprotected = rows
    .filter((r) => !r.enabled || !r.forced || r.policies < 1)
    .map((r) => r.table);
  expect(unprotected).toEqual([]);
});
