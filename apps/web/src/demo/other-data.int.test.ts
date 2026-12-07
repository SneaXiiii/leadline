import { addMember, createUser, createWorkspace } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { otherData } from "./other-data.ts";

describe("otherData", () => {
  test("finds real people and their workspaces, not seeded or test accounts", async ({ db }) => {
    const before = await otherData(db);

    const tester = await createUser(db);
    const testers = await createWorkspace(db, { name: "Throwaway" });
    await addMember(db, testers.id, tester.id, "admin");
    expect(await otherData(db)).toEqual(before);

    const owner = await createUser(db, { email: "owner@harrowfoods.example" });
    const real = await createWorkspace(db, { name: "Harrow Foods" });
    await addMember(db, real.id, owner.id, "admin");
    const after = await otherData(db);
    expect(after.people).toContain("owner@harrowfoods.example");
    expect(after.workspaces).toContain("Harrow Foods");
    expect(after.workspaces).not.toContain("Throwaway");
  });
});
