import { randomUUID } from "node:crypto";
import { describe, expect } from "vitest";
import { schema } from "@/db";
import { test } from "@/test/db";
import { makeMember, makeUser, makeWorkspace } from "@/test/factories";
import { findAppUser, listDevLoginUsers, upsertUser } from "./users";

describe("findAppUser", () => {
  test("returns the user with their workspace and role", async ({ db }) => {
    const workspace = await makeWorkspace(db, "Acme Sales");
    const manager = await makeMember(db, workspace.id, "manager");

    expect(await findAppUser(db, manager.id)).toEqual({
      id: manager.id,
      email: manager.email,
      name: manager.name,
      membership: { workspaceId: workspace.id, workspaceName: "Acme Sales", role: "manager" },
    });
  });

  test("returns a user without a workspace, and null for an unknown id", async ({ db }) => {
    const user = await makeUser(db);
    expect(await findAppUser(db, user.id)).toMatchObject({ id: user.id, membership: null });
    expect(await findAppUser(db, randomUUID())).toBeNull();
  });

  test("picks the workspace the user joined first", async ({ db }) => {
    const first = await makeWorkspace(db, "First");
    const second = await makeWorkspace(db, "Second");
    const user = await makeUser(db);
    await db.insert(schema.memberships).values([
      { workspaceId: second.id, userId: user.id, role: "rep", createdAt: new Date("2026-02-01") },
      { workspaceId: first.id, userId: user.id, role: "admin", createdAt: new Date("2026-01-01") },
    ]);

    expect((await findAppUser(db, user.id))?.membership).toMatchObject({
      workspaceName: "First",
      role: "admin",
    });
  });
});

describe("upsertUser", () => {
  test("creates the row on first sign-in with a lowercase email", async ({ db }) => {
    const id = randomUUID();
    await upsertUser(db, { id, email: "Sara@Example.com", name: "Sara Khan" });
    expect(await findAppUser(db, id)).toMatchObject({
      email: "sara@example.com",
      name: "Sara Khan",
    });
  });

  test("updates the email later and keeps the name when none is given", async ({ db }) => {
    const id = randomUUID();
    await upsertUser(db, { id, email: "sara@example.com", name: "Sara Khan" });
    await upsertUser(db, { id, email: "sara.khan@example.com" });
    expect(await findAppUser(db, id)).toMatchObject({
      email: "sara.khan@example.com",
      name: "Sara Khan",
    });
  });
});

describe("listDevLoginUsers", () => {
  test("lists every user with their role, admins first", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    const rep = await makeMember(db, workspace.id, "rep");
    const admin = await makeMember(db, workspace.id, "admin");
    const loner = await makeUser(db);

    const listed = await listDevLoginUsers(db);
    expect(listed.map((user) => [user.id, user.role])).toEqual([
      [admin.id, "admin"],
      [rep.id, "rep"],
      [loner.id, null],
    ]);
  });
});
