import { testDatabaseUrl } from "@leadline/testing";
import { expect, test } from "vitest";
import { simulate } from "./run.ts";

// Task 5.8: a short run keeps the simulator working; `pnpm simulate` runs the long ones.
test("a few people working at once lose no edits and share no leads", async () => {
  const result = await simulate({
    databaseUrl: testDatabaseUrl(),
    users: 3,
    durationMs: 3_000,
    contacts: 4,
  });
  expect(result.errors).toEqual([]);
  expect(result.lostEdits).toEqual([]);
  expect(result.doubleClaims).toEqual([]);
  expect(result.actions.edit).toBeGreaterThan(0);
  expect(result.ok).toBe(true);
}, 60_000);
