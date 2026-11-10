import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/lib/errors";
import { hasRole, requireRole } from "./roles";
import type { AppUser, Role } from "./users";

const userWith = (role: Role | null): AppUser => ({
  id: "00000000-0000-4000-8000-000000000001",
  email: "someone@example.com",
  name: "Someone",
  membership: role && { workspaceId: "w", workspaceName: "Acme", role },
});

describe("hasRole", () => {
  it("lets higher roles do what lower roles can", () => {
    expect(hasRole(userWith("admin"), "admin")).toBe(true);
    expect(hasRole(userWith("admin"), "manager")).toBe(true);
    expect(hasRole(userWith("admin"), "rep")).toBe(true);
    expect(hasRole(userWith("manager"), "rep")).toBe(true);
    expect(hasRole(userWith("rep"), "rep")).toBe(true);
  });

  it("refuses lower roles, people without a workspace, and nobody", () => {
    expect(hasRole(userWith("rep"), "manager")).toBe(false);
    expect(hasRole(userWith("rep"), "admin")).toBe(false);
    expect(hasRole(userWith("manager"), "admin")).toBe(false);
    expect(hasRole(userWith(null), "rep")).toBe(false);
    expect(hasRole(null, "rep")).toBe(false);
  });
});

describe("requireRole", () => {
  it("returns the user when the role is high enough", () => {
    const admin = userWith("admin");
    expect(requireRole(admin, "manager")).toBe(admin);
  });

  it("throws ForbiddenError otherwise", () => {
    expect(() => requireRole(userWith("rep"), "admin")).toThrow(ForbiddenError);
    expect(() => requireRole(userWith("rep"), "admin")).toThrow("Only admins can do this.");
    expect(() => requireRole(userWith(null), "rep")).toThrow(/need to be in a workspace/);
    expect(() => requireRole(null, "rep")).toThrow(ForbiddenError);
  });
});
