import { describe, expect, it } from "vitest";
import { csvFixtures } from "@/test/fixture-files";
import { parseCsv } from "@/modules/import/parse";
import { cleanEmail, cleanPhone, countryOptions, parseCountry } from "./contact";

describe("cleanPhone", () => {
  // The table lives in fixtures/messy-phones.csv: Name, Phone, Country, Expected (E.164 or FLAG).
  // Pakistan is the default country; the Country column overrides it.
  it("resolves or flags every row of the messy-phones fixture as expected", async () => {
    const { rows } = await parseCsv(csvFixtures()["messy-phones.csv"]);
    expect(rows).toHaveLength(20);

    const results = rows.map(({ values: [name, phone, country, expected] }) => {
      const cleaned = cleanPhone(phone, { defaultCountry: "PK", country });
      return { name, got: cleaned.value ?? "FLAG", expected, problem: cleaned.problem };
    });
    for (const result of results) {
      expect(result.got, result.name).toBe(result.expected);
      // A flagged number always says why; a resolved one never carries a problem.
      expect(!!result.problem, result.name).toBe(result.expected === "FLAG");
    }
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

  it("only ever returns E.164, the format the leads table accepts", () => {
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
