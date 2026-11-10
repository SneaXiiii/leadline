import { asc, eq } from "drizzle-orm";
import { schema, type Db } from "@/db";

const { users, memberships, workspaces } = schema;

export type Role = (typeof schema.membershipRole.enumValues)[number];

export interface AppUser {
  id: string;
  email: string;
  name: string | null;
  /** The user's workspace and role. Null until they create or join a workspace. */
  membership: { workspaceId: string; workspaceName: string; role: Role } | null;
}

/** Loads a user and their workspace by Supabase Auth user id. */
export async function findAppUser(db: Db, userId: string): Promise<AppUser | null> {
  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      workspaceId: memberships.workspaceId,
      workspaceName: workspaces.name,
      role: memberships.role,
    })
    .from(users)
    .leftJoin(memberships, eq(memberships.userId, users.id))
    .leftJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(users.id, userId))
    // A user in several workspaces lands in the one they joined first.
    .orderBy(asc(memberships.createdAt), asc(memberships.workspaceId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const { id, email, name, workspaceId, workspaceName, role } = row;
  return {
    id,
    email,
    name,
    membership: workspaceId && workspaceName && role ? { workspaceId, workspaceName, role } : null,
  };
}

/** Creates the user's row on first sign-in, and keeps email and name current after that. */
export async function upsertUser(
  db: Db,
  user: { id: string; email: string; name?: string | null },
): Promise<void> {
  const email = user.email.toLowerCase();
  await db
    .insert(users)
    .values({ id: user.id, email, name: user.name ?? null })
    .onConflictDoUpdate({
      target: users.id,
      set: { email, ...(user.name ? { name: user.name } : {}) },
    });
}

/** Everyone the dev login can sign in as, with their role. */
export async function listDevLoginUsers(db: Db) {
  return db
    .select({ id: users.id, email: users.email, name: users.name, role: memberships.role })
    .from(users)
    .leftJoin(memberships, eq(memberships.userId, users.id))
    .orderBy(asc(memberships.role), asc(users.email));
}
