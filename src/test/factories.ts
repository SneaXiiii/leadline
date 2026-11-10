import { randomUUID } from "node:crypto";
import { schema, type Db } from "@/db";

type Role = (typeof schema.membershipRole.enumValues)[number];

/** Small builders for test rows. Each takes overrides for the columns a test cares about. */

export async function makeWorkspace(db: Db, name = "Acme") {
  const [workspace] = await db.insert(schema.workspaces).values({ name }).returning();
  return workspace;
}

export async function makeUser(db: Db, overrides: Partial<typeof schema.users.$inferInsert> = {}) {
  const id = overrides.id ?? randomUUID();
  const [user] = await db
    .insert(schema.users)
    .values({ id, email: `user-${id}@example.com`, name: "Test User", ...overrides })
    .returning();
  return user;
}

export async function makeMember(db: Db, workspaceId: string, role: Role) {
  const user = await makeUser(db);
  await db.insert(schema.memberships).values({ workspaceId, userId: user.id, role });
  return user;
}

export async function makeLead(
  db: Db,
  workspaceId: string,
  overrides: Partial<typeof schema.leads.$inferInsert> = {},
) {
  const [lead] = await db
    .insert(schema.leads)
    .values({ workspaceId, name: "Sara Khan", ...overrides })
    .returning();
  return lead;
}

export async function makeSource(
  db: Db,
  workspaceId: string,
  overrides: Partial<typeof schema.sources.$inferInsert> = {},
) {
  const [source] = await db
    .insert(schema.sources)
    .values({ workspaceId, kind: "google_sheet", name: "Leads sheet", ...overrides })
    .returning();
  return source;
}
