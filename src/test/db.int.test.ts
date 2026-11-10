import { describe, expect } from "vitest";
import { schema } from "@/db";
import { test } from "./db";

const { workspaces } = schema;

describe("db fixture", () => {
  test("a test can write to the database", async ({ db }) => {
    await db.insert(workspaces).values({ name: "Acme" });
    expect(await db.select().from(workspaces)).toHaveLength(1);
  });

  test("the next test starts clean, because the last one was rolled back", async ({ db }) => {
    expect(await db.select().from(workspaces)).toEqual([]);
  });
});
