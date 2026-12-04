import { schema, type MembershipRole, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { and, eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors.ts";
import { FakeAuthAdmin } from "../providers/fake-auth-admin.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { acceptInvitation, listInvitationsForUser } from "./accept.ts";
import { changeRole, inviteMember, listInvitations, listTeam, revokeInvitation } from "./team.ts";

const { auditLog, invitations, memberships } = schema;
const redirectTo = "http://localhost:3000/welcome";

async function actorWith(db: Transaction, role: MembershipRole = "admin") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, role);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return { workspaceId, actor };
}

async function member(db: Transaction, userId: string): Promise<Member> {
  const found = await findMember(db, userId);
  if (!found) throw new Error("no member");
  return found;
}

describe("inviting people", () => {
  test("an admin invites a new person: invitation saved, email sent, audited", async ({ db }) => {
    const { actor, workspaceId } = await actorWith(db);
    const auth = new FakeAuthAdmin(db);

    const result = await inviteMember(
      db,
      auth,
      actor,
      { email: " New@Example.test ", role: "manager" },
      { redirectTo },
    );

    expect(result).toEqual({ emailed: true });
    expect(auth.invited).toEqual([{ email: "new@example.test", redirectTo }]);
    const open = await listInvitations(db, actor);
    expect(open).toMatchObject([{ email: "new@example.test", role: "manager" }]);
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.workspaceId, workspaceId), eq(auditLog.action, "invitation.created")));
    expect(entry?.newValues).toEqual({ email: "new@example.test", role: "manager" });
  });

  test("someone with an account already isn't emailed; they see it on /welcome", async ({ db }) => {
    const { actor } = await actorWith(db);
    const existing = await createUser(db, { email: "has-account@example.test" });
    const auth = new FakeAuthAdmin(db);

    const result = await inviteMember(
      db,
      auth,
      actor,
      { email: "has-account@example.test", role: "member" },
      { redirectTo },
    );
    expect(result).toEqual({ emailed: false });
    expect(auth.invited).toEqual([]);
    expect(await listInvitationsForUser(db, existing.id)).toMatchObject([{ role: "member" }]);
  });

  test("you can't invite someone already in the workspace, or invite twice", async ({ db }) => {
    const { actor, workspaceId } = await actorWith(db);
    const teammate = await createUser(db, { email: "in@example.test" });
    await addMember(db, workspaceId, teammate.id, "member");
    const auth = new FakeAuthAdmin(db);

    await expect(
      inviteMember(db, auth, actor, { email: "in@example.test", role: "member" }, { redirectTo }),
    ).rejects.toThrow(ConflictError);

    await inviteMember(
      db,
      auth,
      actor,
      { email: "twice@example.test", role: "member" },
      { redirectTo },
    );
    await expect(
      inviteMember(db, auth, actor, { email: "TWICE@example.test", role: "admin" }, { redirectTo }),
    ).rejects.toThrow("already has an open invitation");
  });

  test("an expired invitation doesn't block a new one", async ({ db }) => {
    const { actor } = await actorWith(db);
    const auth = new FakeAuthAdmin(db);
    const longAgo = new Date(Date.now() - 30 * 86_400_000);
    await inviteMember(
      db,
      auth,
      actor,
      { email: "late@example.test", role: "member" },
      { redirectTo, now: longAgo },
    );
    // The first invite created their account, so the second one isn't emailed.
    const again = await inviteMember(
      db,
      auth,
      actor,
      { email: "late@example.test", role: "member" },
      { redirectTo },
    );
    expect(again.emailed).toBe(false);
    expect(await listInvitations(db, actor)).toHaveLength(1);
  });

  test("members and managers can't invite or see invitations", async ({ db }) => {
    for (const role of ["member", "manager"] as const) {
      const { actor } = await actorWith(db, role);
      const auth = new FakeAuthAdmin(db);
      await expect(
        inviteMember(db, auth, actor, { email: "x@example.test", role: "member" }, { redirectTo }),
      ).rejects.toThrow(ForbiddenError);
      await expect(listInvitations(db, actor)).rejects.toThrow(ForbiddenError);
    }
  });

  test("an admin can withdraw an invitation", async ({ db }) => {
    const { actor } = await actorWith(db);
    await inviteMember(
      db,
      new FakeAuthAdmin(db),
      actor,
      { email: "gone@example.test", role: "member" },
      { redirectTo },
    );
    const [open] = await listInvitations(db, actor);
    await revokeInvitation(db, actor, { invitationId: open?.id });
    expect(await listInvitations(db, actor)).toEqual([]);
    await expect(revokeInvitation(db, actor, { invitationId: open?.id })).rejects.toThrow(
      NotFoundError,
    );
  });
});

describe("accepting an invitation", () => {
  test("the invitee joins with the invited role, once", async ({ db }) => {
    const { actor, workspaceId } = await actorWith(db);
    const auth = new FakeAuthAdmin(db);
    await inviteMember(
      db,
      auth,
      actor,
      { email: "sara@example.test", role: "manager" },
      { redirectTo },
    );
    const invitee = await auth.findUserByEmail("sara@example.test");
    if (!invitee) throw new Error("invite created no account");

    const [invitation] = await listInvitationsForUser(db, invitee.id);
    expect(invitation).toMatchObject({ workspaceName: "Test Workspace", role: "manager" });

    await acceptInvitation(db, invitee.id, { invitationId: invitation?.id, fullName: "Sara Khan" });
    expect(await findMember(db, invitee.id)).toMatchObject({
      workspaceId,
      role: "manager",
      fullName: "Sara Khan",
    });
    expect(await listInvitationsForUser(db, invitee.id)).toEqual([]);
    await expect(
      acceptInvitation(db, invitee.id, { invitationId: invitation?.id, fullName: "Sara" }),
    ).rejects.toThrow(NotFoundError);
  });

  test("nobody else can accept it", async ({ db }) => {
    const { actor } = await actorWith(db);
    await inviteMember(
      db,
      new FakeAuthAdmin(db),
      actor,
      { email: "meant@example.test", role: "admin" },
      { redirectTo },
    );
    const [open] = await listInvitations(db, actor);
    const intruder = await createUser(db);
    await expect(
      acceptInvitation(db, intruder.id, { invitationId: open?.id, fullName: "Mallory" }),
    ).rejects.toThrow(NotFoundError);
    expect(await findMember(db, intruder.id)).toBeNull();
  });

  test("an expired invitation can't be accepted", async ({ db }) => {
    const { actor } = await actorWith(db);
    const auth = new FakeAuthAdmin(db);
    await inviteMember(
      db,
      auth,
      actor,
      { email: "slow@example.test", role: "member" },
      { redirectTo },
    );
    const invitee = await auth.findUserByEmail("slow@example.test");
    const [open] = await listInvitations(db, actor);
    const later = new Date(Date.now() + 8 * 86_400_000);
    await expect(
      acceptInvitation(db, invitee?.id ?? "", { invitationId: open?.id, fullName: "Slow" }, later),
    ).rejects.toThrow(NotFoundError);
  });
});

describe("changing roles", () => {
  test("an admin changes a member's role; the change is audited", async ({ db }) => {
    const { actor, workspaceId } = await actorWith(db);
    const teammate = await createUser(db);
    await addMember(db, workspaceId, teammate.id, "member");
    const target = await member(db, teammate.id);
    const [row] = await db.select().from(memberships).where(eq(memberships.userId, target.userId));

    await changeRole(db, actor, { membershipId: row?.id, role: "manager" });

    const team = await listTeam(db, actor);
    expect(team.find((t) => t.userId === teammate.id)?.role).toBe("manager");
    const [entry] = await db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.workspaceId, workspaceId), eq(auditLog.action, "membership.role_changed")),
      );
    expect(entry).toMatchObject({ oldValues: { role: "member" }, newValues: { role: "manager" } });
  });

  test("the last admin can't be demoted", async ({ db }) => {
    const { actor } = await actorWith(db);
    const [mine] = await db.select().from(memberships).where(eq(memberships.userId, actor.userId));
    await expect(changeRole(db, actor, { membershipId: mine?.id, role: "member" })).rejects.toThrow(
      ConflictError,
    );
  });

  test("with two admins, one can step down", async ({ db }) => {
    const { actor, workspaceId } = await actorWith(db);
    const other = await createUser(db);
    await addMember(db, workspaceId, other.id, "admin");
    const [mine] = await db.select().from(memberships).where(eq(memberships.userId, actor.userId));
    await changeRole(db, actor, { membershipId: mine?.id, role: "member" });
    expect((await member(db, actor.userId)).role).toBe("member");
  });

  test("non-admins can't change roles, and nobody can reach another workspace", async ({ db }) => {
    const { actor: manager } = await actorWith(db, "manager");
    const [mine] = await db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, manager.userId));
    await expect(
      changeRole(db, manager, { membershipId: mine?.id, role: "admin" }),
    ).rejects.toThrow(ForbiddenError);

    const { actor: admin } = await actorWith(db);
    await expect(changeRole(db, admin, { membershipId: mine?.id, role: "member" })).rejects.toThrow(
      NotFoundError,
    );
    const stored = await db.select().from(invitations).limit(0);
    expect(stored).toEqual([]);
  });
});
