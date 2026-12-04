import { schema, type Transaction } from "@leadline/db";
import { createWorkspace } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError } from "../errors.ts";
import { FakeAuthAdmin } from "../providers/fake-auth-admin.ts";
import { findMember } from "./membership.ts";
import { isFirstRun, setUpFirstWorkspace } from "./setup.ts";

const { auditLog, users, workspaces } = schema;

const input = {
  workspaceName: "  Acme Leads ",
  fullName: "Ayesha Admin",
  email: "Ayesha@Acme.test",
  password: "correct-horse",
};

/** The test runs against the dev database: start from no workspaces (rolled back afterwards). */
async function emptyDatabase(db: Transaction) {
  await db.delete(workspaces);
}

describe("first-run setup", () => {
  test("creates the workspace and its first admin", async ({ db }) => {
    await emptyDatabase(db);
    expect(await isFirstRun(db)).toBe(true);

    const { workspaceId, userId } = await setUpFirstWorkspace(db, new FakeAuthAdmin(db), input);

    expect(await isFirstRun(db)).toBe(false);
    expect(await findMember(db, userId)).toMatchObject({
      workspaceId,
      workspaceName: "Acme Leads",
      email: "ayesha@acme.test",
      fullName: "Ayesha Admin",
      role: "admin",
    });
    const audit = await db.select().from(auditLog).where(eq(auditLog.workspaceId, workspaceId));
    expect(audit.map((a) => a.action).sort()).toEqual(["membership.created", "workspace.created"]);
    expect(audit.every((a) => a.actorId === userId)).toBe(true);
  });

  test("is refused once a workspace exists, and creates no account", async ({ db }) => {
    await emptyDatabase(db);
    await createWorkspace(db);
    const auth = new FakeAuthAdmin(db);
    await expect(setUpFirstWorkspace(db, auth, input)).rejects.toThrow(ConflictError);
    expect(await auth.findUserByEmail(input.email)).toBeNull();
  });

  test("invalid input is refused before anything is created", async ({ db }) => {
    await emptyDatabase(db);
    const auth = new FakeAuthAdmin(db);
    await expect(
      setUpFirstWorkspace(db, auth, { ...input, password: "short", workspaceName: " " }),
    ).rejects.toThrow();
    expect(await isFirstRun(db)).toBe(true);
    expect(await db.select().from(users).where(eq(users.email, "ayesha@acme.test"))).toEqual([]);
  });
});

describe("first-run setup racing another setup", () => {
  test("the loser's new account is deleted again", async ({ db }) => {
    await emptyDatabase(db);
    // Someone else's setup finishes while this one is creating its account.
    class RacingAuthAdmin extends FakeAuthAdmin {
      override async createUser(args: { email: string; password: string; fullName: string }) {
        const created = await super.createUser(args);
        await createWorkspace(db, { name: "Winner" });
        return created;
      }
    }
    const auth = new RacingAuthAdmin(db);
    await expect(setUpFirstWorkspace(db, auth, input)).rejects.toThrow(ConflictError);
    expect(auth.deleted).toHaveLength(1);
    expect(await auth.findUserByEmail(input.email)).toBeNull();
  });
});
