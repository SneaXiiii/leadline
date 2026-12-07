import { describe, expect, test } from "vitest";
import { ForbiddenError } from "../errors.ts";
import { ACTIONS, assertCan, can, type Action } from "./permissions.ts";

const adminOnly: Action[] = [
  "members.invite",
  "members.change_role",
  "invitations.read",
  "invitations.revoke",
  "fields.manage",
  "settings.manage",
];

describe("permissions", () => {
  test("admins can do everything", () => {
    for (const action of ACTIONS) expect(can("admin", action)).toBe(true);
  });

  test.each(adminOnly)("only admins may %s", (action) => {
    expect(can("manager", action)).toBe(false);
    expect(can("member", action)).toBe(false);
  });

  test("everyone in a workspace can see it and its team", () => {
    for (const role of ["admin", "manager", "member"] as const) {
      expect(can(role, "workspace.read")).toBe(true);
      expect(can(role, "members.read")).toBe(true);
    }
  });

  test("everyone manages their own saved views, logs activity and works the call queue", () => {
    for (const role of ["admin", "manager", "member"] as const) {
      expect(can(role, "views.manage")).toBe(true);
      expect(can(role, "activities.log")).toBe(true);
      expect(can(role, "tasks.manage")).toBe(true);
      expect(can(role, "leads.call")).toBe(true);
    }
  });

  test("managers read the audit log; members don't", () => {
    expect(can("manager", "audit.read")).toBe(true);
    expect(can("member", "audit.read")).toBe(false);
  });

  test("assertCan throws ForbiddenError", () => {
    expect(() => {
      assertCan({ role: "member" }, "members.invite");
    }).toThrow(ForbiddenError);
    expect(() => {
      assertCan({ role: "admin" }, "members.invite");
    }).not.toThrow();
  });
});
