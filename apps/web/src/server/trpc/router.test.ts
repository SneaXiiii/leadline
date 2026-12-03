import { ACTIONS } from "@leadline/core";
import { describe, expect, test } from "vitest";
import { appRouter } from "./router.ts";

interface ProcedureDef {
  _def: { meta?: { permission?: string } };
}

describe("appRouter", () => {
  // At runtime tRPC keeps a flat map of path -> procedure ("members.list"); its type is nested.
  const procedures = Object.entries(
    appRouter._def.procedures as unknown as Record<string, ProcedureDef>,
  );

  test("has procedures", () => {
    expect(procedures.length).toBeGreaterThan(0);
  });

  test.each(procedures)("%s declares a known permission", (_path, procedure) => {
    expect(ACTIONS).toContain(procedure._def.meta?.permission);
  });
});
