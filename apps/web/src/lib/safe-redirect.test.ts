import { describe, expect, test } from "vitest";
import { safeNextPath } from "./safe-redirect.ts";

describe("safeNextPath", () => {
  test.each([
    ["/team", "/team"],
    ["/leads?stage=new", "/leads?stage=new"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    [undefined, "/"],
    ["", "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
