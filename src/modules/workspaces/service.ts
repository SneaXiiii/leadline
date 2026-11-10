import { and, asc, eq, isNull } from "drizzle-orm";
import { schema, type Db } from "@/db";
import { requireRole } from "@/lib/auth/roles";
import type { AppUser, Role } from "@/lib/auth/users";
import { ForbiddenError, UserError } from "@/lib/errors";

const { workspaces, users, memberships, workspaceInvites } = schema;

const ROLES: readonly Role[] = schema.membershipRole.enumValues;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A user who isn't in a workspace yet creates one and becomes its admin. */
export async function createWorkspace(db: Db, user: AppUser, name: string) {
  if (user.membership) throw new UserError("You already belong to a workspace.");
  const trimmed = name.trim();
  if (!trimmed) throw new UserError("Give your workspace a name.");
  if (trimmed.length > 80) throw new UserError("Keep the workspace name under 80 characters.");

  return db.transaction(async (tx) => {
    const [workspace] = await tx.insert(workspaces).values({ name: trimmed }).returning();
    await tx
      .insert(memberships)
      .values({ workspaceId: workspace.id, userId: user.id, role: "admin" });
    return workspace;
  });
}

/** Admin only. Invites an email address to the admin's workspace with a role. */
export async function inviteMember(db: Db, actor: AppUser, input: { email: string; role: string }) {
  const { workspaceId } = requireRole(actor, "admin").membership;
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new UserError("Enter a valid email address.");
  if (!ROLES.includes(input.role as Role)) throw new UserError("Pick a role.");
  const role = input.role as Role;

  const [member] = await db
    .select({ id: users.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(users.email, email)));
  if (member) throw new UserError(`${email} is already on the team.`);

  const pending = and(
    eq(workspaceInvites.workspaceId, workspaceId),
    eq(workspaceInvites.email, email),
    isNull(workspaceInvites.acceptedAt),
  );
  // Inviting the same email again just changes the role on the pending invite.
  const [updated] = await db
    .update(workspaceInvites)
    .set({ role, invitedBy: actor.id })
    .where(pending)
    .returning();
  if (updated) return updated;
  const [invite] = await db
    .insert(workspaceInvites)
    .values({ workspaceId, email, role, invitedBy: actor.id })
    .returning();
  return invite;
}

/** Admin only. Cancels a pending invite in the admin's workspace. */
export async function revokeInvite(db: Db, actor: AppUser, inviteId: string): Promise<void> {
  const { workspaceId } = requireRole(actor, "admin").membership;
  await db
    .delete(workspaceInvites)
    .where(
      and(
        eq(workspaceInvites.id, inviteId),
        eq(workspaceInvites.workspaceId, workspaceId),
        isNull(workspaceInvites.acceptedAt),
      ),
    );
}

/** Admin only. Everyone in the admin's workspace, and the invites still waiting. */
export async function listTeam(db: Db, actor: AppUser) {
  const { workspaceId } = requireRole(actor, "admin").membership;
  const members = await db
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspaceId))
    .orderBy(asc(memberships.role), asc(users.email));
  const invites = await db
    .select({
      id: workspaceInvites.id,
      email: workspaceInvites.email,
      role: workspaceInvites.role,
    })
    .from(workspaceInvites)
    .where(and(eq(workspaceInvites.workspaceId, workspaceId), isNull(workspaceInvites.acceptedAt)))
    .orderBy(asc(workspaceInvites.email));
  return { members, invites };
}

/** Admin only. Takes someone off the team. Their past activity stays. */
export async function removeMember(db: Db, actor: AppUser, userId: string): Promise<void> {
  const { workspaceId } = requireRole(actor, "admin").membership;
  if (userId === actor.id) throw new UserError("You can't remove yourself from the workspace.");
  await db
    .delete(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
}

/** Invites waiting for this user's email address. */
export async function pendingInvitesFor(db: Db, user: AppUser) {
  return db
    .select({
      id: workspaceInvites.id,
      workspaceName: workspaces.name,
      role: workspaceInvites.role,
    })
    .from(workspaceInvites)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvites.workspaceId))
    .where(and(eq(workspaceInvites.email, user.email), isNull(workspaceInvites.acceptedAt)))
    .orderBy(asc(workspaceInvites.createdAt));
}

/** The invited person joins the workspace. Only works for an invite sent to their own email. */
export async function acceptInvite(
  db: Db,
  user: AppUser,
  inviteId: string,
  now: Date,
): Promise<void> {
  if (user.membership) throw new UserError("You already belong to a workspace.");
  await db.transaction(async (tx) => {
    const [invite] = await tx
      .update(workspaceInvites)
      .set({ acceptedAt: now })
      .where(
        and(
          eq(workspaceInvites.id, inviteId),
          eq(workspaceInvites.email, user.email),
          isNull(workspaceInvites.acceptedAt),
        ),
      )
      .returning();
    if (!invite) throw new ForbiddenError("This invite isn't for you, or it was withdrawn.");
    await tx
      .insert(memberships)
      .values({ workspaceId: invite.workspaceId, userId: user.id, role: invite.role });
  });
}
