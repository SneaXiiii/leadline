import { describe, expect, test } from "vitest";
import { assertLocal, DEMO_USERS, SEED_USERS } from "./index.ts";

describe("seed", () => {
  test("has one admin, one manager and two members", () => {
    expect(SEED_USERS.map((u) => u.role).sort()).toEqual(["admin", "manager", "member", "member"]);
    expect(DEMO_USERS.map((u) => u.role).sort()).toEqual(["admin", "manager", "member", "member"]);
  });

  test("the demo's people are fictional, on a domain that can't receive mail", () => {
    for (const user of DEMO_USERS) expect(user.email).toMatch(/@crescent\.test$/);
    expect(new Set([...SEED_USERS, ...DEMO_USERS].map((u) => u.id)).size).toBe(8);
  });

  test("only runs against a local stack", () => {
    expect(() => {
      assertLocal("postgresql://postgres:postgres@127.0.0.1:54322/postgres");
    }).not.toThrow();
    expect(() => {
      assertLocal("http://localhost:54321");
    }).not.toThrow();
    expect(() => {
      assertLocal("postgresql://user:pw@db.example.supabase.co:5432/postgres");
    }).toThrow("Refusing to seed db.example.supabase.co");
  });
});
