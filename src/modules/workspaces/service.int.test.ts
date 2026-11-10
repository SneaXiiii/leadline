import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { schema, type Db } from "@/db";
import { findAppUser, type AppUser, type Role } from "@/lib/auth/users";
import { ForbiddenError, UserError } from "@/lib/errors";
import { test } from "@/test/db";
import { makeMember, makeUser, makeWorkspace } from "@/test/factories";
import {
  acceptInvite,
  createWorkspace,
  inviteMember,
  listTeam,
  pendingInvitesFor,
  removeMember,
  revokeInvite,
} from "./service";

const NOW = new Date("2026-11-10T12:00:00Z");

async function appUser(db: Db, id: string): Promise<AppUser> {
  return (await findAppUser(db, id))!;
}

/** A workspace with one member of the given role, loaded the way the app loads users. */
async function memberOfNewWorkspace(db: Db, role: Role) {
  const workspace = await makeWorkspace(db);
  const member = await makeMember(db, workspace.id, role);
  return { workspace, user: await appUser(db, member.id) };
}

describe("admin routes refuse everyone but admins", () => {
  for (const role of ["rep", "manager"] as const) {
    test(`a ${role} can't invite, list the team, revoke an invite or remove a member`, async ({
      db,
    }) => {
      const { workspace, user } = await memberOfNewWorkspace(db, role);
      const admin = await appUser(db, (await makeMember(db, workspace.id, "admin")).id);
      const invite = await inviteMember(db, admin, { email: "new@example.com", role: "rep" });

      await expect(
        inviteMember(db, user, { email: "friend@example.com", role: "admin" }),
      ).rejects.toThrow(ForbiddenError);
      await expect(listTeam(db, user)).rejects.toThrow(ForbiddenError);
      await expect(revokeInvite(db, user, invite.id)).rejects.toThrow(ForbiddenError);
      await expect(removeMember(db, user, admin.id)).rejects.toThrow(ForbiddenError);

      // Nothing changed.
      const team = await listTeam(db, admin);
      expect(team.members).toHaveLength(2);
      expect(team.invites.map((row) => row.email)).toEqual(["new@example.com"]);
    });
  }

  test("someone with no workspace is refused too", async ({ db }) => {
    const outsider = await appUser(db, (await makeUser(db)).id);
    await expect(
      inviteMember(db, outsider, { email: "a@example.com", role: "rep" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(listTeam(db, outsider)).rejects.toThrow(ForbiddenError);
  });

  test("an admin can't touch another workspace's invites or members", async ({ db }) => {
    const { user: admin } = await memberOfNewWorkspace(db, "admin");
    const { workspace: other, user: otherAdmin } = await memberOfNewWorkspace(db, "admin");
    const otherRep = await makeMember(db, other.id, "rep");
    const invite = await inviteMember(db, otherAdmin, { email: "new@example.com", role: "rep" });

    await revokeInvite(db, admin, invite.id);
    await removeMember(db, admin, otherRep.id);

    const team = await listTeam(db, otherAdmin);
    expect(team.invites).toHaveLength(1);
    expect(team.members).toHaveLength(2);
  });
});

describe("createWorkspace", () => {
  test("makes the creator the admin", async ({ db }) => {
    const user = await appUser(db, (await makeUser(db)).id);
    const workspace = await createWorkspace(db, user, "  Acme Sales  ");
    expect(workspace.name).toBe("Acme Sales");
    expect((await appUser(db, user.id)).membership).toEqual({
      workspaceId: workspace.id,
      workspaceName: "Acme Sales",
      role: "admin",
    });
  });

  test("needs a name, and refuses someone who already has a workspace", async ({ db }) => {
    const user = await appUser(db, (await makeUser(db)).id);
    await expect(createWorkspace(db, user, "   ")).rejects.toThrow(UserError);
    const { user: member } = await memberOfNewWorkspace(db, "rep");
    await expect(createWorkspace(db, member, "Second")).rejects.toThrow(/already belong/);
  });
});

describe("invites", () => {
  test("an admin invites by email; the email is lowercased", async ({ db }) => {
    const { user: admin } = await memberOfNewWorkspace(db, "admin");
    await inviteMember(db, admin, { email: " Sara@Example.com ", role: "manager" });
    expect((await listTeam(db, admin)).invites).toMatchObject([
      { email: "sara@example.com", role: "manager" },
    ]);
  });

  test("inviting the same email again changes the role instead of adding a second invite", async ({
    db,
  }) => {
    const { user: admin } = await memberOfNewWorkspace(db, "admin");
    await inviteMember(db, admin, { email: "sara@example.com", role: "rep" });
    await inviteMember(db, admin, { email: "sara@example.com", role: "manager" });
    expect((await listTeam(db, admin)).invites).toMatchObject([
      { email: "sara@example.com", role: "manager" },
    ]);
  });

  test("bad input is refused with a message for the user", async ({ db }) => {
    const { workspace, user: admin } = await memberOfNewWorkspace(db, "admin");
    const rep = await makeMember(db, workspace.id, "rep");
    await expect(inviteMember(db, admin, { email: "not-an-email", role: "rep" })).rejects.toThrow(
      "Enter a valid email address.",
    );
    await expect(
      inviteMember(db, admin, { email: "a@example.com", role: "owner" }),
    ).rejects.toThrow("Pick a role.");
    await expect(inviteMember(db, admin, { email: rep.email, role: "rep" })).rejects.toThrow(
      /already on the team/,
    );
  });

  test("the invited person sees the invite and joins with the invited role", async ({ db }) => {
    const { workspace, user: admin } = await memberOfNewWorkspace(db, "admin");
    const invite = await inviteMember(db, admin, { email: "sara@example.com", role: "manager" });
    const sara = await appUser(db, (await makeUser(db, { email: "sara@example.com" })).id);

    expect(await pendingInvitesFor(db, sara)).toEqual([
      { id: invite.id, workspaceName: workspace.name, role: "manager" },
    ]);
    await acceptInvite(db, sara, invite.id, NOW);

    expect((await appUser(db, sara.id)).membership).toMatchObject({
      workspaceId: workspace.id,
      role: "manager",
    });
    expect(await pendingInvitesFor(db, sara)).toEqual([]);
    const [stored] = await db
      .select()
      .from(schema.workspaceInvites)
      .where(eq(schema.workspaceInvites.id, invite.id));
    expect(stored.acceptedAt).toEqual(NOW);
  });

  test("nobody else can use the invite, and a revoked invite is dead", async ({ db }) => {
    const { user: admin } = await memberOfNewWorkspace(db, "admin");
    const invite = await inviteMember(db, admin, { email: "sara@example.com", role: "admin" });
    const stranger = await appUser(db, (await makeUser(db)).id);
    await expect(acceptInvite(db, stranger, invite.id, NOW)).rejects.toThrow(ForbiddenError);
    expect((await appUser(db, stranger.id)).membership).toBeNull();

    await revokeInvite(db, admin, invite.id);
    const sara = await appUser(db, (await makeUser(db, { email: "sara@example.com" })).id);
    await expect(acceptInvite(db, sara, invite.id, NOW)).rejects.toThrow(ForbiddenError);
  });
});

describe("removeMember", () => {
  test("an admin removes a teammate but can't remove themselves", async ({ db }) => {
    const { workspace, user: admin } = await memberOfNewWorkspace(db, "admin");
    const rep = await makeMember(db, workspace.id, "rep");

    await removeMember(db, admin, rep.id);
    expect((await appUser(db, rep.id)).membership).toBeNull();
    await expect(removeMember(db, admin, admin.id)).rejects.toThrow(/can't remove yourself/);
  });
});
