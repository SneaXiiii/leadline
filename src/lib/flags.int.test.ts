import { describe, expect } from "vitest";
import { test } from "@/test/db";
import { makeWorkspace } from "@/test/factories";
import { isEnabled, isFlagName, listFlags, setFlag } from "./flags";

describe("feature flags", () => {
  test("are off until a workspace turns them on", async ({ db }) => {
    const workspace = await makeWorkspace(db);
    expect(await isEnabled(db, workspace.id, "callQueue")).toBe(false);
    expect((await listFlags(db, workspace.id)).every((flag) => !flag.enabled)).toBe(true);
  });

  test("are switched on and off per workspace", async ({ db }) => {
    const acme = await makeWorkspace(db, "Acme");
    const other = await makeWorkspace(db, "Other");

    await setFlag(db, acme.id, "callQueue", true);
    expect(await isEnabled(db, acme.id, "callQueue")).toBe(true);
    expect(await isEnabled(db, acme.id, "sheetWriteBack")).toBe(false);
    expect(await isEnabled(db, other.id, "callQueue")).toBe(false);
    expect(await listFlags(db, acme.id)).toContainEqual(
      expect.objectContaining({ name: "callQueue", enabled: true }),
    );

    await setFlag(db, acme.id, "callQueue", false);
    expect(await isEnabled(db, acme.id, "callQueue")).toBe(false);
  });

  test("only known names count as flags", () => {
    expect(isFlagName("callQueue")).toBe(true);
    expect(isFlagName("toString")).toBe(false);
    expect(isFlagName(undefined)).toBe(false);
  });
});
