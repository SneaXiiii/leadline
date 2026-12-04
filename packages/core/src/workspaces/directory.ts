import { schema, type Db, type MembershipRole } from "@leadline/db";
import { asc, eq } from "drizzle-orm";

const { memberships, users, workspaces } = schema;

export interface DirectoryEntry {
  userId: string;
  email: string;
  fullName: string;
  workspaceName: string;
  role: MembershipRole;
}

/**
 * Everyone in every workspace, for the local dev login only. Reads across workspaces, so it
 * must be called with the owner connection and never exposed outside development.
 */
export async function listAllMembers(db: Db, limit = 50): Promise<DirectoryEntry[]> {
  return db
    .select({
      userId: users.id,
      email: users.email,
      fullName: users.fullName,
      workspaceName: workspaces.name,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .orderBy(asc(workspaces.createdAt), asc(memberships.role), asc(users.email))
    .limit(limit);
}
