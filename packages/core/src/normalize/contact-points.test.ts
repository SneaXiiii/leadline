import { describe, expect, it } from "vitest";
import { cleanEmail, cleanPhone, countryOptions, parseCountry } from "./contact-points.ts";

// Messy inputs from several countries (name, phone, row country, expected E.164 or FLAG), with
// Pakistan as the workspace default. The same table becomes a fixture file in task 4.1.
const MESSY_PHONES: [string, string, string, string][] = [
  ["Local with spaces", "0300 1234567", "", "+923001234567"],
  ["Local with dashes", "0300-123-4567", "", "+923001234567"],
  ["International with plus", "+92 300 1234567", "", "+923001234567"],
  ["International with 00", "0092 300 1234567", "", "+923001234567"],
  ["Country code, no plus", "923001234567", "", "+923001234567"],
  ["Brackets and dots", "(0321) 456.7890", "", "+923214567890"],
  ["Spaces around", "  03335551234  ", "", "+923335551234"],
  ["US local", "(212) 736-5000", "US", "+12127365000"],
  ["US with 1", "1-617-542-3000", "US", "+16175423000"],
  ["UK local", "07911 123456", "GB", "+447911123456"],
  ["UK international", "+44 7911 123456", "GB", "+447911123456"],
  ["UAE local", "050 123 4567", "AE", "+971501234567"],
  ["UAE with 00", "00971 50 123 4567", "AE", "+971501234567"],
  ["Plus beats country column", "+44 7911 123456", "US", "+447911123456"],
  ["Too short", "0300 12345", "", "FLAG"],
  ["Too long", "0300 1234567890123", "", "FLAG"],
  ["Two numbers in one cell", "03001234567 / 03211234567", "", "FLAG"],
  ["Words", "call after 5pm", "", "FLAG"],
  ["US without area code", "736-5000", "US", "FLAG"],
  ["Just digits, no country fits", "12345", "", "FLAG"],
];

describe("cleanPhone", () => {
  it.each(MESSY_PHONES)("%s: %j (%s) -> %s", (_name, phone, country, expected) => {
    const cleaned = cleanPhone(phone, { defaultCountry: "PK", country });
    expect(cleaned.value ?? "FLAG").toBe(expected);
    // A flagged number always says why; a resolved one never carries a problem.
    expect(Boolean(cleaned.problem)).toBe(expected === "FLAG");
  });

  it.each([
    // [input, default country, row country, expected]
    ["0300 1234567", "PK", "", "+923001234567"],
    ["3001234567", "PK", "", "+923001234567"], // Excel dropped the leading zero
    ["03001234567", "pk", "", "+923001234567"],
    ["0300 1234567", "US", "Pakistan", "+923001234567"],
    ["(212) 736-5000", "PK", "United States", "+12127365000"],
    ["212.736.5000", "PK", "USA", "+12127365000"],
    ["020 7946 0958", "PK", "UK", "+442079460958"],
    ["0044 20 7946 0958", "PK", "", "+442079460958"],
    ["+971 50 123 4567", null, "", "+971501234567"],
    ["050-123-4567", "PK", "UAE", "+971501234567"],
    ["+1 (617) 542-3000 ext. 12", "PK", "", "+16175423000"],
    // An unknown country cell falls back to the default.
    ["0300 1234567", "PK", "Atlantis", "+923001234567"],
  ])("cleans %j (default %s, row country %j)", (input, defaultCountry, country, expected) => {
    expect(cleanPhone(input, { defaultCountry, country })).toEqual({
      value: expected,
      problem: null,
    });
  });

  it.each([
    ["0300 1234567", {}, "No country code, and no default country is set"],
    ["447911123456", { defaultCountry: "PK" }, "Could be a local or an international number"],
    ["+92 300 12345", { defaultCountry: "PK" }, "Not a valid international number"],
    ["0300 1234567 or 0321 1234567", { defaultCountry: "PK" }, "Not a phone number"],
    ["0300 1234567, 0321 1234567", { defaultCountry: "PK" }, "More than one number in the cell"],
    ["3.00123E+09", { defaultCountry: "PK" }, "Looks like a number Excel shortened"],
    ["N/A", { defaultCountry: "PK" }, "Not a phone number"],
    ["555-0100", { defaultCountry: "US" }, "Not a valid number for US"],
  ])("flags %j", (input, context, problem) => {
    expect(cleanPhone(input, context)).toEqual({ value: null, problem });
  });

  it("treats a blank cell as no phone, not a problem", () => {
    for (const blank of ["", "   ", null, undefined]) {
      expect(cleanPhone(blank, { defaultCountry: "PK" })).toEqual({ value: null, problem: null });
    }
  });

  it("only ever returns E.164, the format the database accepts", () => {
    const e164 = /^[+][1-9][0-9]{6,14}$/;
    for (const input of ["0300 1234567", "(212) 736-5000", "+44 7911 123456", "abc", "12"]) {
      const { value } = cleanPhone(input, { defaultCountry: "PK" });
      if (value !== null) expect(value).toMatch(e164);
    }
  });
});

describe("parseCountry", () => {
  it("reads ISO codes and English names", () => {
    expect(parseCountry("pk")).toBe("PK");
    expect(parseCountry(" Pakistan ")).toBe("PK");
    expect(parseCountry("United Kingdom")).toBe("GB");
    expect(parseCountry("UK")).toBe("GB");
    expect(parseCountry("United Arab Emirates")).toBe("AE");
    expect(parseCountry("")).toBeNull();
    expect(parseCountry("Atlantis")).toBeNull();
  });

  it("lists countries for the picker, sorted by name", () => {
    const options = countryOptions();
    expect(options.find((option) => option.code === "PK")?.name).toBe("Pakistan");
    expect(options.length).toBeGreaterThan(200);
    const names = options.map((option) => option.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("cleanEmail", () => {
  it.each([
    ["Sara.Khan@Example.COM", "sara.khan@example.com"],
    ["  ahmed@example.com  ", "ahmed@example.com"],
    ["mailto:emma@example.com", "emma@example.com"],
    ["Emma Smith <Emma@Example.com>", "emma@example.com"],
    ["first+tag@sub.example.co.uk", "first+tag@sub.example.co.uk"],
  ])("cleans %j", (input, expected) => {
    expect(cleanEmail(input)).toEqual({ value: expected, problem: null });
  });

  it.each([
    ["sara@example", "Not a valid email address"],
    ["sara.example.com", "Not a valid email address"],
    ["sara@@example.com", "More than one address in the cell"],
    ["a@example.com; b@example.com", "More than one address in the cell"],
    ["sara khan@example.com", "Not a valid email address"],
    ["none", "Not a valid email address"],
    ["sara@example..com", "Not a valid email address"],
  ])("flags %j", (input, problem) => {
    expect(cleanEmail(input)).toEqual({ value: null, problem });
  });

  it("treats a blank cell as no email", () => {
    expect(cleanEmail("  ")).toEqual({ value: null, problem: null });
    expect(cleanEmail(null)).toEqual({ value: null, problem: null });
  });
});
