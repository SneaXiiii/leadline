import { describe, expect, test } from "vitest";
import { isAllowedUrl } from "../providers/http.ts";
import { parseSheetLink, sheetCsvUrl } from "./google-sheets.ts";

const ID = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";

describe("Google Sheets links (task 4.3)", () => {
  test.each([
    [`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`, null],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=1386834576`, "1386834576"],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=42#gid=42`, "42"],
    [`https://docs.google.com/spreadsheets/u/1/d/${ID}/htmlview`, null],
    [` https://docs.google.com/spreadsheets/d/${ID} `, null],
  ])("%s → its CSV export", (link, gid) => {
    const parsed = parseSheetLink(link);
    expect(parsed).toEqual({ kind: "doc", id: ID, gid });
    expect(sheetCsvUrl(parsed)).toBe(
      `https://docs.google.com/spreadsheets/d/${ID}/export?format=csv${gid ? `&gid=${gid}` : ""}`,
    );
  });

  test("a sheet published to the web uses its published CSV", () => {
    const link =
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vQabc_def-123/pubhtml?gid=7&single=true";
    expect(sheetCsvUrl(parseSheetLink(link))).toBe(
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vQabc_def-123/pub?output=csv&gid=7",
    );
  });

  test.each([
    "not a link",
    "http://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMd/edit",
    "https://docs.google.com.evil.example/spreadsheets/d/1BxiMVs0XRA5nFMd/edit",
    "https://docs.google.com/document/d/1BxiMVs0XRA5nFMd/edit",
    "https://drive.google.com/file/d/1BxiMVs0XRA5nFMd/view",
    "https://docs.google.com/spreadsheets/d/short/edit",
  ])("refuses %s", (link) => {
    expect(() => parseSheetLink(link)).toThrow("Paste the link to a Google Sheet.");
  });

  test("only https on allowed hosts, without ports or logins", () => {
    const hosts = ["docs.google.com", "googleusercontent.com"];
    expect(isAllowedUrl("https://docs.google.com/x", hosts)).toBe(true);
    expect(isAllowedUrl("https://doc-0c-sheets.googleusercontent.com/x", hosts)).toBe(true);
    expect(isAllowedUrl("http://docs.google.com/x", hosts)).toBe(false);
    expect(isAllowedUrl("https://docs.google.com:8443/x", hosts)).toBe(false);
    expect(isAllowedUrl("https://user@docs.google.com/x", hosts)).toBe(false);
    expect(isAllowedUrl("https://evilgoogleusercontent.com/x", hosts)).toBe(false);
    expect(isAllowedUrl("https://169.254.169.254/latest", hosts)).toBe(false);
    expect(isAllowedUrl("https://accounts.google.com/x", hosts)).toBe(false);
  });
});
