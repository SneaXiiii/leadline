import { schema, withUser } from "@leadline/db";
import { createUser, createWorkspaceWithUser, addMember } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq, sql } from "drizzle-orm";
import { describe, expect } from "vitest";

const { auditLog, invitations, memberships, users, workspaces } = schema;

describe("row-level security: workspaces are isolated", () => {
  test("a user can't read another workspace's rows", async ({ db }) => {
    const mine = await createWorkspaceWithUser(db, "admin");
    const theirs = await createWorkspaceWithUser(db, "admin");
    await db.insert(auditLog).values([
      { workspaceId: mine.workspaceId, actorId: mine.user.id, action: "test", entityType: "x" },
      { workspaceId: theirs.workspaceId, actorId: theirs.user.id, action: "test", entityType: "x" },
    ]);
    await db.insert(invitations).values({
      workspaceId: theirs.workspaceId,
      email: "new@example.test",
      role: "member",
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const seen = await withUser(db, mine.user.id, async (tx) => ({
      workspaces: await tx.select({ id: workspaces.id }).from(workspaces),
      memberships: await tx.select({ ws: memberships.workspaceId }).from(memberships),
      users: await tx.select({ id: users.id }).from(users),
      audit: await tx.select({ ws: auditLog.workspaceId }).from(auditLog),
      invitations: await tx.select().from(invitations),
    }));

    expect(seen.workspaces).toEqual([{ id: mine.workspaceId }]);
    expect(seen.memberships).toEqual([{ ws: mine.workspaceId }]);
    expect(seen.users).toEqual([{ id: mine.user.id }]);
    expect(seen.audit).toEqual([{ ws: mine.workspaceId }]);
    expect(seen.invitations).toEqual([]);
  });

  test("teammates can see each other's profiles", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
    const teammate = await createUser(db);
    await addMember(db, workspaceId, teammate.id, "member");
    const ids = await withUser(db, user.id, (tx) => tx.select({ id: users.id }).from(users));
    expect(ids.map((r) => r.id).sort()).toEqual([user.id, teammate.id].sort());
  });

  test("a user can't write into another workspace", async ({ db }) => {
    const mine = await createWorkspaceWithUser(db, "admin");
    const theirs = await createWorkspaceWithUser(db, "admin");
    const outsider = await createUser(db);

    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, mine.user.id, (inner) =>
        inner
          .insert(memberships)
          .values({ workspaceId: theirs.workspaceId, userId: outsider.id, role: "admin" }),
      ),
    );
    expect(refused).toMatch(/row-level security/);

    const renamed = await withUser(db, mine.user.id, (tx) =>
      tx
        .update(workspaces)
        .set({ name: "Taken over" })
        .where(eq(workspaces.id, theirs.workspaceId))
        .returning(),
    );
    expect(renamed).toEqual([]);
  });

  test("someone signed out (anon) sees nothing", async ({ db }) => {
    await createWorkspaceWithUser(db);
    const refused = await rejectedBy(db, async (tx) => {
      await tx.execute(sql`set local role anon`);
      await tx.select().from(workspaces);
    });
    expect(refused).toMatch(/permission denied/);
  });
});

describe("row-level security: roles inside a workspace", () => {
  test("only admins add members or change roles", async ({ db }) => {
    const { workspaceId, user: member } = await createWorkspaceWithUser(db, "member");
    const newcomer = await createUser(db);

    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.id, (inner) =>
        inner.insert(memberships).values({ workspaceId, userId: newcomer.id, role: "admin" }),
      ),
    );
    expect(refused).toMatch(/row-level security/);

    const promoted = await withUser(db, member.id, (tx) =>
      tx
        .update(memberships)
        .set({ role: "admin" })
        .where(eq(memberships.userId, member.id))
        .returning(),
    );
    expect(promoted).toEqual([]);
  });

  test("an admin can add a member", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    const newcomer = await createUser(db);
    await withUser(db, admin.id, (tx) =>
      tx.insert(memberships).values({ workspaceId, userId: newcomer.id, role: "member" }),
    );
    const rows = await db
      .select()
      .from(memberships)
      .where(eq(memberships.workspaceId, workspaceId));
    expect(rows).toHaveLength(2);
  });

  test("members can't read the audit log; managers can", async ({ db }) => {
    const { workspaceId, user: manager } = await createWorkspaceWithUser(db, "manager");
    const member = await createUser(db);
    await addMember(db, workspaceId, member.id, "member");
    await db
      .insert(auditLog)
      .values({ workspaceId, actorId: manager.id, action: "test", entityType: "x" });

    const asMember = await withUser(db, member.id, (tx) => tx.select().from(auditLog));
    const asManager = await withUser(db, manager.id, (tx) => tx.select().from(auditLog));
    expect(asMember).toEqual([]);
    expect(asManager).toHaveLength(1);
  });

  test("the audit log is append-only for the app role", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    await withUser(db, admin.id, (tx) =>
      tx
        .insert(auditLog)
        .values({ workspaceId, actorId: admin.id, action: "test", entityType: "x" }),
    );
    for (const write of [
      () => sql`update audit_log set action = 'changed'`,
      () => sql`delete from audit_log`,
    ]) {
      const refused = await rejectedBy(db, (tx) =>
        withUser(tx, admin.id, (inner) => inner.execute(write())),
      );
      expect(refused).toMatch(/permission denied/);
    }
  });

  test("you can't write audit entries in someone else's name", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    const other = await createUser(db);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, user.id, (inner) =>
        inner
          .insert(auditLog)
          .values({ workspaceId, actorId: other.id, action: "x", entityType: "x" }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
  });
});

describe("auth accounts and profiles", () => {
  test("creating an auth account creates its profile", async ({ db }) => {
    const user = await createUser(db, { email: "Sara@Example.test", fullName: "Sara Khan" });
    const [profile] = await db.select().from(users).where(eq(users.id, user.id));
    expect(profile).toMatchObject({ email: "Sara@Example.test", fullName: "Sara Khan" });
  });

  test("emails are unique regardless of case", async ({ db }) => {
    await createUser(db, { email: "dup@example.test" });
    const refused = await rejectedBy(db, (tx) => createUser(tx, { email: "DUP@example.test" }));
    expect(refused).toBe("users_email_key");
  });
});
