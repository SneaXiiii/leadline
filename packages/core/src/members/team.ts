import { schema, withUser, type Db, type MembershipRole } from "@leadline/db";
import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import type { AuthAdmin } from "../providers/auth-admin.ts";
import {
  changeRoleInput,
  inviteInput,
  revokeInvitationInput,
  setManagerInput,
} from "../schemas/members.ts";
import type { Member } from "../workspaces/membership.ts";

const { invitations, memberships, users } = schema;

/** How long an invitation stays open. */
export const INVITATION_DAYS = 7;

export interface TeamMember {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: MembershipRole;
  /** Who they report to (task 5.2). */
  managerId: string | null;
}

/** Everyone in the actor's workspace. */
export async function listTeam(db: Db, actor: Member): Promise<TeamMember[]> {
  assertCan(actor, "members.read");
  return withUser(db, actor.userId, (tx) =>
    tx
      .select({
        membershipId: memberships.id,
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
        role: memberships.role,
        managerId: memberships.managerId,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, actor.workspaceId))
      .orderBy(asc(users.fullName), asc(users.email)),
  );
}

export interface OpenInvitation {
  id: string;
  email: string;
  role: MembershipRole;
  expiresAt: Date;
}

/** Invitations not yet accepted, revoked or expired. Admins only. */
export async function listInvitations(
  db: Db,
  actor: Member,
  now = new Date(),
): Promise<OpenInvitation[]> {
  assertCan(actor, "invitations.read");
  return withUser(db, actor.userId, (tx) =>
    tx
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(
        and(
          eq(invitations.workspaceId, actor.workspaceId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, now),
        ),
      )
      .orderBy(asc(invitations.createdAt)),
  );
}

/**
 * Invites someone by email with a role. New people get Supabase's invitation email; people who
 * already have an account see the invitation on /welcome the next time they sign in.
 */
export async function inviteMember(
  db: Db,
  auth: AuthAdmin,
  actor: Member,
  input: unknown,
  options: { redirectTo: string; now?: Date },
): Promise<{ emailed: boolean }> {
  assertCan(actor, "members.invite");
  const { email, role } = inviteInput.parse(input);
  const now = options.now ?? new Date();

  const existing = await auth.findUserByEmail(email);
  return withUser(db, actor.userId, async (tx) => {
    if (existing) {
      const [already] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.userId, existing.id)),
        );
      if (already) throw new ConflictError(`${email} is already in this workspace.`);
    }

    // An earlier invitation that simply ran out doesn't block a new one.
    await tx
      .update(invitations)
      .set({ revokedAt: now, updatedBy: actor.userId })
      .where(
        and(
          eq(invitations.workspaceId, actor.workspaceId),
          sql`lower(${invitations.email}) = ${email}`,
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          lte(invitations.expiresAt, now),
        ),
      );

    const inserted = await tx
      .insert(invitations)
      .values({
        workspaceId: actor.workspaceId,
        email,
        role,
        expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86_400_000),
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: invitations.id });
    const invitation = inserted[0];
    if (!invitation) throw new ConflictError(`${email} already has an open invitation.`);

    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "invitation.created",
      entityType: "invitation",
      entityId: invitation.id,
      newValues: { email, role },
    });

    // Last, inside the transaction: if the email can't be sent, nothing is saved.
    if (existing) return { emailed: false };
    await auth.inviteUser({ email, redirectTo: options.redirectTo });
    return { emailed: true };
  });
}

/** Changes a member's role. The workspace always keeps at least one admin. */
export async function changeRole(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "members.change_role");
  const { membershipId, role } = changeRoleInput.parse(input);

  await withUser(db, actor.userId, async (tx) => {
    // Admins are locked in a fixed order so two demotions at once can't both pass the check.
    const admins = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.role, "admin")))
      .orderBy(asc(memberships.id))
      .for("update");
    const [target] = await tx
      .select({ id: memberships.id, role: memberships.role, userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.id, membershipId), eq(memberships.workspaceId, actor.workspaceId)))
      .for("update");
    if (!target) throw new NotFoundError("That person isn't in this workspace.");
    if (target.role === role) return;
    if (target.role === "admin" && admins.length === 1) {
      throw new ConflictError(
        "A workspace needs at least one admin. Make someone else admin first.",
      );
    }

    await tx
      .update(memberships)
      .set({ role, updatedBy: actor.userId, version: sql`${memberships.version} + 1` })
      .where(eq(memberships.id, membershipId));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "membership.role_changed",
      entityType: "membership",
      entityId: membershipId,
      oldValues: { role: target.role },
      newValues: { role },
    });
  });
}

/**
 * Sets who a person reports to (task 5.2): a manager in the same workspace, or nobody. A manager
 * sees the records of everyone who reports to them.
 */
export async function setManager(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "members.change_role");
  const { membershipId, managerId } = setManagerInput.parse(input);
  await withUser(db, actor.userId, async (tx) => {
    const [target] = await tx
      .select({ userId: memberships.userId, managerId: memberships.managerId })
      .from(memberships)
      .where(and(eq(memberships.id, membershipId), eq(memberships.workspaceId, actor.workspaceId)))
      .for("update");
    if (!target) throw new NotFoundError("That person isn't in this workspace.");
    if (managerId !== null) {
      if (managerId === target.userId) {
        throw new ValidationError("Someone can't be their own manager.");
      }
      const [manager] = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.userId, managerId)),
        );
      if (manager?.role !== "manager") {
        throw new ValidationError("Choose someone with the manager role.");
      }
    }
    if (target.managerId === managerId) return;
    await tx
      .update(memberships)
      .set({ managerId, updatedBy: actor.userId, version: sql`${memberships.version} + 1` })
      .where(eq(memberships.id, membershipId));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "membership.manager_changed",
      entityType: "membership",
      entityId: membershipId,
      oldValues: { managerId: target.managerId },
      newValues: { managerId },
    });
  });
}

/** Withdraws an open invitation. */
export async function revokeInvitation(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "invitations.revoke");
  const { invitationId } = revokeInvitationInput.parse(input);
  await withUser(db, actor.userId, async (tx) => {
    const [revoked] = await tx
      .update(invitations)
      .set({ revokedAt: new Date(), updatedBy: actor.userId })
      .where(
        and(
          eq(invitations.id, invitationId),
          eq(invitations.workspaceId, actor.workspaceId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .returning({ email: invitations.email, role: invitations.role });
    if (!revoked) throw new NotFoundError("That invitation is no longer open.");
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "invitation.revoked",
      entityType: "invitation",
      entityId: invitationId,
      oldValues: { email: revoked.email, role: revoked.role },
    });
  });
}
