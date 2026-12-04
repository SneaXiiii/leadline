import { newId, schema, type MembershipRole, type Transaction } from "@leadline/db";
import { sql } from "drizzle-orm";

const { memberships, workspaces } = schema;

export interface TestUser {
  id: string;
  email: string;
}

/** A Supabase Auth account (its public.users profile is created by the sync trigger). */
export async function createUser(
  db: Transaction,
  overrides: { email?: string; fullName?: string } = {},
): Promise<TestUser> {
  const id = newId();
  const email = overrides.email ?? `user-${id}@example.test`;
  const metadata = JSON.stringify({ full_name: overrides.fullName ?? "Test User" });
  await db.execute(
    sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${metadata}::jsonb)`,
  );
  return { id, email };
}

export async function createWorkspace(
  db: Transaction,
  overrides: { name?: string } = {},
): Promise<{ id: string; name: string }> {
  const [row] = await db
    .insert(workspaces)
    .values({ name: overrides.name ?? "Test Workspace" })
    .returning({ id: workspaces.id, name: workspaces.name });
  if (!row) throw new Error("workspace insert returned nothing");
  return row;
}

export async function addMember(
  db: Transaction,
  workspaceId: string,
  userId: string,
  role: MembershipRole,
): Promise<void> {
  await db.insert(memberships).values({ workspaceId, userId, role });
}

/** A workspace with one user in it, holding `role`. */
export async function createWorkspaceWithUser(
  db: Transaction,
  role: MembershipRole = "admin",
): Promise<{ workspaceId: string; user: TestUser }> {
  const user = await createUser(db);
  const { id: workspaceId } = await createWorkspace(db);
  await addMember(db, workspaceId, user.id, role);
  return { workspaceId, user };
}
