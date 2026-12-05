import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FIXTURES, fixturePath } from "./fixtures.ts";

describe("import fixtures (task 4.1)", () => {
  const readme = readFileSync(join(fixturePath("clean-leads.csv"), "..", "README.md"), "utf8");

  test.each(FIXTURES)("%s is committed and described in the README", (name) => {
    expect(existsSync(fixturePath(name))).toBe(true);
    expect(readme).toContain(`## ${name}`);
  });

  test("messy-leads.csv keeps its BOM and CRLF line endings", () => {
    const bytes = readFileSync(fixturePath("messy-leads.csv"));
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.toString("utf8")).toContain("\r\n");
  });
});
