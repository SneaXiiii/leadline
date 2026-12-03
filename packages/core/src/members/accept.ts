import { schema, type Db, type MembershipRole } from "@leadline/db";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { NotFoundError } from "../errors.ts";
import { acceptInvitationInput } from "../schemas/members.ts";

const { invitations, memberships, users, workspaces } = schema;

export interface InvitationForUser {
  id: string;
  workspaceName: string;
  role: MembershipRole;
}

/**
 * Open invitations addressed to this user's email. A system read (the invitee isn't a member
 * yet, so RLS would hide them): call with the owner connection.
 */
export async function listInvitationsForUser(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<InvitationForUser[]> {
  return db
    .select({ id: invitations.id, workspaceName: workspaces.name, role: invitations.role })
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .innerJoin(users, sql`lower(${users.email}) = lower(${invitations.email})`)
    .where(
      and(
        eq(users.id, userId),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, now),
      ),
    )
    .orderBy(asc(invitations.createdAt));
}

/**
 * Joins the workspace an invitation is for, with the invited role. Only the person the
 * invitation was addressed to can accept it, once, before it expires. A system action.
 */
export async function acceptInvitation(
  db: Db,
  userId: string,
  input: unknown,
  now = new Date(),
): Promise<{ workspaceId: string }> {
  const { invitationId, fullName } = acceptInvitationInput.parse(input);

  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .select({
        id: invitations.id,
        workspaceId: invitations.workspaceId,
        role: invitations.role,
        invitedBy: invitations.createdBy,
      })
      .from(invitations)
      .innerJoin(users, sql`lower(${users.email}) = lower(${invitations.email})`)
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(users.id, userId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, now),
        ),
      )
      .for("update", { of: invitations });
    if (!invitation) {
      throw new NotFoundError("This invitation has expired or was withdrawn. Ask for a new one.");
    }

    await tx.update(users).set({ fullName }).where(eq(users.id, userId));
    const [membership] = await tx
      .insert(memberships)
      .values({
        workspaceId: invitation.workspaceId,
        userId,
        role: invitation.role,
        createdBy: invitation.invitedBy,
        updatedBy: userId,
      })
      .onConflictDoNothing()
      .returning({ id: memberships.id });
    await tx
      .update(invitations)
      .set({ acceptedAt: now, updatedBy: userId })
      .where(eq(invitations.id, invitation.id));

    await recordAudit(tx, {
      workspaceId: invitation.workspaceId,
      actorId: userId,
      action: "invitation.accepted",
      entityType: "invitation",
      entityId: invitation.id,
    });
    if (membership) {
      await recordAudit(tx, {
        workspaceId: invitation.workspaceId,
        actorId: userId,
        action: "membership.created",
        entityType: "membership",
        entityId: membership.id,
        newValues: { userId, role: invitation.role },
      });
    }
    return { workspaceId: invitation.workspaceId };
  });
}
