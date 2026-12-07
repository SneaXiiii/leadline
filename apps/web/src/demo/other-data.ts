import type { Db } from "@leadline/db";
import { DEMO_USERS, SEED_USERS } from "@leadline/db/seed";
import { sql } from "drizzle-orm";

// `pnpm demo` resets the database to the demo company. Before it does, it looks for anything a
// person would miss: someone who isn't a seeded or test account, or a workspace they belong to.

/** Email domains of accounts the seeds and tests create, and the simulator's. */
const THROWAWAY_DOMAINS = [
  ...new Set([...SEED_USERS, ...DEMO_USERS].map((u) => u.email.split("@")[1] ?? "")),
  "example.test",
];

export interface OtherData {
  workspaces: string[];
  people: string[];
}

/** Workspaces and people in the database that a reset would delete and nobody could re-create. */
export async function otherData(db: Db): Promise<OtherData> {
  const domains = sql.join(
    THROWAWAY_DOMAINS.map((d) => sql`${d}`),
    sql`, `,
  );
  const people = await db.execute<{ email: string }>(
    sql`select email from public.users
        where split_part(lower(email), '@', 2) not in (${domains}) order by email`,
  );
  const workspaces = await db.execute<{ name: string }>(
    sql`select distinct w.name from workspaces w
        join memberships m on m.workspace_id = w.id
        join public.users u on u.id = m.user_id
        where split_part(lower(u.email), '@', 2) not in (${domains}) order by w.name`,
  );
  return { workspaces: workspaces.map((w) => w.name), people: people.map((p) => p.email) };
}
