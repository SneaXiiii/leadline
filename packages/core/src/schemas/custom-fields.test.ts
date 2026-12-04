import { describe, expect, test } from "vitest";
import {
  cleanCustomFields,
  fieldDefinitionCreate,
  fieldKeyFromLabel,
  type FieldDefinitionInfo,
} from "./custom-fields.ts";

const defs: FieldDefinitionInfo[] = [
  { key: "tier", label: "Tier", type: "picklist", options: ["Gold", "Silver"], required: false },
  { key: "seats", label: "Seats", type: "number", options: [], required: false },
  { key: "renewal", label: "Renewal", type: "date", options: [], required: false },
  { key: "vip", label: "VIP", type: "boolean", options: [], required: false },
  { key: "source", label: "Source", type: "text", options: [], required: true },
];

describe("fieldKeyFromLabel", () => {
  test.each([
    ["Budget band", "budget_band"],
    ["  Budget (PKR) ", "budget_pkr"],
    ["2nd phone", "f_2nd_phone"],
    ["Café owner", "cafe_owner"],
    ["!!!", "field"],
  ])("%j -> %j", (label, key) => {
    expect(fieldKeyFromLabel(label)).toBe(key);
  });
});

describe("cleanCustomFields", () => {
  test("cleans each type and merges into the existing values", () => {
    const { values, issues } = cleanCustomFields(
      defs,
      { tier: "gold", seats: "1,200", renewal: "2027-01-31", vip: "false", source: " Web " },
      { tier: "Silver", old_field: "kept" },
      false,
    );
    expect(issues).toEqual([]);
    expect(values).toEqual({
      tier: "Gold",
      seats: 1200,
      renewal: "2027-01-31",
      vip: false,
      source: "Web",
      old_field: "kept",
    });
  });

  test("names every problem", () => {
    const { issues } = cleanCustomFields(
      defs,
      { tier: "Bronze", seats: "ten", renewal: "31/01/2027", vip: "maybe", source: "", nope: 1 },
      {},
      false,
    );
    expect(issues).toEqual([
      { key: "tier", message: "Choose one of: Gold, Silver." },
      { key: "seats", message: "Enter a number." },
      { key: "renewal", message: "Use a date like 2027-01-31." },
      { key: "vip", message: "Choose yes or no." },
      { key: "source", message: "Enter Source." },
      { key: "nope", message: "There's no such field." },
    ]);
  });

  test("blank clears a value; creating needs every required field", () => {
    expect(cleanCustomFields(defs, { tier: "" }, { tier: "Gold" }, false).values).toEqual({});
    expect(cleanCustomFields(defs, {}, {}, true).issues).toEqual([
      { key: "source", message: "Enter Source." },
    ]);
  });
});

describe("fieldDefinitionCreate", () => {
  test("a picklist needs distinct choices", () => {
    const base = { recordType: "contact", label: "Size", type: "picklist" } as const;
    expect(fieldDefinitionCreate.safeParse(base).success).toBe(false);
    expect(fieldDefinitionCreate.safeParse({ ...base, options: ["S", "M"] }).success).toBe(true);
  });
});
