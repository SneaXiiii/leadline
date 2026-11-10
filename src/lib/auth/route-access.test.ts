import { describe, expect, it } from "vitest";
import { routeAccess } from "./route-access";

const production = { devTools: false };
const local = { devTools: true };

describe("routeAccess", () => {
  it("never serves the dev tools panel in production, even to a signed-in user", () => {
    for (const path of ["/dev", "/dev/", "/dev/jobs", "/api/dev/reset"]) {
      expect(routeAccess(path, { ...production, signedIn: true }), path).toBe("not-found");
      expect(routeAccess(path, { ...production, signedIn: false }), path).toBe("not-found");
    }
  });

  it("serves the dev tools panel outside production, to signed-in users only", () => {
    expect(routeAccess("/dev", { ...local, signedIn: true })).toBe("allow");
    expect(routeAccess("/dev", { ...local, signedIn: false })).toBe("login");
    expect(routeAccess("/api/dev/reset", { ...local, signedIn: false })).toBe("unauthorized");
  });

  it("doesn't mistake other paths for dev tools", () => {
    expect(routeAccess("/developers", { ...production, signedIn: true })).toBe("allow");
    expect(routeAccess("/device", { ...production, signedIn: true })).toBe("allow");
  });

  it("lets anyone reach the public paths", () => {
    for (const path of ["/login", "/auth/callback", "/api/health"]) {
      expect(routeAccess(path, { ...production, signedIn: false }), path).toBe("allow");
    }
  });

  it("sends signed-out visitors to the login page, and answers 401 on API routes", () => {
    expect(routeAccess("/", { ...production, signedIn: false })).toBe("login");
    expect(routeAccess("/settings/team", { ...production, signedIn: false })).toBe("login");
    expect(routeAccess("/loginx", { ...production, signedIn: false })).toBe("login");
    expect(routeAccess("/api/leads", { ...production, signedIn: false })).toBe("unauthorized");
  });

  it("lets signed-in users through everywhere else", () => {
    expect(routeAccess("/", { ...production, signedIn: true })).toBe("allow");
    expect(routeAccess("/api/leads", { ...production, signedIn: true })).toBe("allow");
  });
});
