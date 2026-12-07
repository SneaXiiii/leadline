import { describe, expect, test } from "vitest";
import { devLoginOn, type DevLoginSettings } from "./dev-login-rule.ts";

const local = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const on = (overrides: Partial<DevLoginSettings>) =>
  devLoginOn({
    nodeEnv: "development",
    DEMO_LOGIN: true,
    LEADLINE_DEMO: false,
    DATABASE_URL: local,
    ...overrides,
  });

describe("one-click sign-in", () => {
  test("is on in development when DEMO_LOGIN=true", () => {
    expect(on({})).toBe(true);
    expect(on({ DEMO_LOGIN: false })).toBe(false);
  });

  test("is off in a production build unless pnpm demo serves it from this machine", () => {
    expect(on({ nodeEnv: "production" })).toBe(false);
    expect(on({ nodeEnv: "production", LEADLINE_DEMO: true })).toBe(true);
    expect(on({ nodeEnv: "production", LEADLINE_DEMO: true, DEMO_LOGIN: false })).toBe(false);
    expect(
      on({
        nodeEnv: "production",
        LEADLINE_DEMO: true,
        DATABASE_URL: "postgresql://u:p@db.example.supabase.co:5432/postgres",
      }),
    ).toBe(false);
  });
});
