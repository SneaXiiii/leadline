import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { checkEnv, loadServerEnv, serverEnvSchema } from "./env.ts";

const valid = {
  DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

describe("server environment", () => {
  test("a complete environment parses, with defaults for optional variables", () => {
    expect(loadServerEnv(valid)).toEqual({
      ...valid,
      DEMO_LOGIN: false,
      LEADLINE_DEMO: false,
      LOG_LEVEL: "info",
    });
  });

  test("DEMO_LOGIN is a boolean", () => {
    expect(loadServerEnv({ ...valid, DEMO_LOGIN: "true" }).DEMO_LOGIN).toBe(true);
  });

  test("a missing variable is named in the message, with how to fix it", () => {
    const { DATABASE_URL: _omitted, ...rest } = valid;
    const result = checkEnv(serverEnvSchema, rest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("DATABASE_URL: required");
    expect(result.message).toContain("Copy .env.example to .env.local");
  });

  test("a blank variable counts as missing", () => {
    expect(() => loadServerEnv({ ...valid, SUPABASE_SECRET_KEY: "" })).toThrow(
      "SUPABASE_SECRET_KEY: required",
    );
  });

  test("an invalid variable says what's wrong without echoing its value", () => {
    const secretLooking = "not a url sb_secret_leak";
    const result = checkEnv(serverEnvSchema, { ...valid, DATABASE_URL: secretLooking });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("DATABASE_URL: must be a postgresql:// URL");
    expect(result.message).not.toContain(secretLooking);
  });

  test("every problem is listed at once", () => {
    const result = checkEnv(serverEnvSchema, { LOG_LEVEL: "loud" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    for (const name of Object.keys(valid)) expect(result.message).toContain(name);
    expect(result.message).toContain("LOG_LEVEL: must be one of");
  });

  test(".env.example lists every variable", () => {
    const example = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8");
    const names = example.split(/\r?\n/).map((line) => line.split("=")[0]?.trim());
    const listed = new Set(names);
    for (const name of Object.keys(serverEnvSchema.shape)) expect(listed).toContain(name);
  });
});
