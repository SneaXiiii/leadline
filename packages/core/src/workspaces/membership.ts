import { schema, withUser, type Db, type MembershipRole } from "@leadline/db";
import { asc, eq } from "drizzle-orm";

const { memberships, users, workspaces } = schema;

/** The signed-in person in the context of their workspace. */
export interface Member {
  userId: string;
  email: string;
  fullName: string;
  workspaceId: string;
  workspaceName: string;
  /** IANA timezone for "today" and due times. */
  workspaceTimezone: string;
  role: MembershipRole;
}

/**
 * The workspace this user works in, with their role, or null if they belong to none.
 * Phase 1 has one workspace per person; if there are several, the oldest membership wins.
 */
export async function findMember(db: Db, userId: string): Promise<Member | null> {
  return withUser(db, userId, async (tx) => {
    const [row] = await tx
      .select({
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        workspaceTimezone: workspaces.timezone,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, userId))
      .orderBy(asc(memberships.createdAt))
      .limit(1);
    return row ?? null;
  });
}
