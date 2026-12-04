import { createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { findMember } from "./membership.ts";

describe("findMember", () => {
  test("returns the user's workspace and role", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "manager");
    expect(await findMember(db, user.id)).toMatchObject({
      userId: user.id,
      email: user.email,
      workspaceId,
      workspaceName: "Test Workspace",
      role: "manager",
    });
  });

  test("is null for someone in no workspace", async ({ db }) => {
    const user = await createUser(db);
    expect(await findMember(db, user.id)).toBeNull();
  });
});
