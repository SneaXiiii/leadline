import { describe, expect, it } from "vitest";
import { checkAuth, checkDatabase } from "./health";

// Nothing listens on port 1, so these fail fast without needing the local stack.
const DEAD_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:1/postgres";
const DEAD_SUPABASE_URL = "http://127.0.0.1:1";

describe("checkDatabase", () => {
  it("says which variable is missing", async () => {
    expect(await checkDatabase(undefined)).toEqual({
      ok: false,
      error: "DATABASE_URL is not set",
    });
  });

  it("reports an unreachable database instead of throwing", async () => {
    const result = await checkDatabase(DEAD_DATABASE_URL);
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty("error");
  });
});

describe("checkAuth", () => {
  it("says which variables are missing", async () => {
    const result = await checkAuth(undefined, undefined);
    expect(result).toEqual({
      ok: false,
      error: "NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set",
    });
  });

  it("reports an unreachable auth server instead of throwing", async () => {
    const result = await checkAuth(DEAD_SUPABASE_URL, "key");
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty("error");
  });
});
