import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/errors";
import { checkMapping, customTarget, guessMapping, rowHash, rowMapper, SKIP } from "./mapping";

describe("guessMapping", () => {
  it("maps the usual headers to lead fields and keeps the rest as custom fields", () => {
    expect(guessMapping(["Name", "Company", "Phone", "Email", "Status", "City"])).toEqual({
      Name: "name",
      Company: "company",
      Phone: "phone",
      Email: "email",
      Status: "status",
      City: "custom:City",
    });
  });

  it.each([
    ["Full Name", "name"],
    ["Customer name", "name"],
    ["Client", "name"],
    ["First Name", "first_name"],
    ["surname", "last_name"],
    ["Mobile No.", "phone"],
    ["Contact number", "phone"],
    ["WhatsApp", "phone"],
    ["Cell #", "phone"],
    ["E-mail", "email"],
    ["Email Address", "email"],
    ["Organisation", "company"],
    ["Business name", "company"],
    ["Lead status", "status"],
    ["Stage", "status"],
    ["Country", "country"],
    ["country_code", "country"],
  ])("reads %j as %s", (header, field) => {
    expect(guessMapping([header])[header]).toBe(field);
  });

  it("doesn't mistake other columns for lead fields", () => {
    const mapping = guessMapping(["Lead source", "Budget", "Notes", "Signed up", "Company size"]);
    expect(Object.values(mapping).filter((target) => !target.startsWith("custom:"))).toEqual([
      "company",
    ]);
    expect(mapping.Budget).toBe("custom:Budget");
  });

  it("gives each lead field to one column only", () => {
    const mapping = guessMapping(["Phone", "Mobile", "Email", "Work email"]);
    expect(mapping).toEqual({
      Phone: "phone",
      Mobile: "custom:Mobile",
      Email: "email",
      "Work email": "custom:Work email",
    });
  });

  it("uses first and last name columns when there is no full name", () => {
    expect(guessMapping(["First name", "Last name", "Phone"])).toEqual({
      "First name": "first_name",
      "Last name": "last_name",
      Phone: "phone",
    });
  });

  it("recognises an email column, and an unnamed phone column, from their values", () => {
    const mapping = guessMapping(
      ["Who", "Reach them at", "Column C", "Order id"],
      [
        ["Sara", "sara@example.com", "0300 1234567", "20261101"],
        ["Emma", "emma@example.com", "+1 212 736 5000", "20261102"],
        ["Ali", "", "0321-4567890", "20261103"],
      ],
    );
    expect(mapping["Reach them at"]).toBe("email");
    expect(mapping["Column C"]).toBe("phone");
    // A named column of long numbers is left alone.
    expect(mapping["Order id"]).toBe("custom:Order id");
    expect(mapping.Who).toBe("custom:Who");
  });

  it("keeps a header in another script as a custom field", () => {
    expect(guessMapping(["Name", "Phone", "شہر"])["شہر"]).toBe("custom:شہر");
  });

  it("starts from what was chosen for the same headers last time", () => {
    const remembered = { City: "custom:Town", Status: SKIP, Phone: "phone", Gone: "email" };
    expect(guessMapping(["Name", "Phone", "Status", "City", "Email"], [], remembered)).toEqual({
      Name: "name",
      Phone: "phone",
      Status: SKIP,
      City: "custom:Town",
      Email: "email",
    });
    // A remembered field that another column already took falls back to the guess.
    expect(guessMapping(["Tel", "Phone"], [], { Tel: "phone", Phone: "phone" })).toEqual({
      Tel: "phone",
      Phone: "custom:Phone",
    });
  });
});

describe("checkMapping", () => {
  const headers = ["Name", "Phone", "City"];

  it("fills in skipped columns and tidies custom names", () => {
    expect(checkMapping(headers, { Name: "name", City: "custom:  Town " })).toEqual({
      Name: "name",
      Phone: SKIP,
      City: "custom:Town",
    });
    // Columns that aren't in the sheet are ignored.
    expect(checkMapping(headers, { Name: "name", Fax: "phone" })).not.toHaveProperty("Fax");
  });

  it("refuses two columns for one field, unknown fields and unnamed custom fields", () => {
    expect(() => checkMapping(headers, { Name: "phone", Phone: "phone" })).toThrow(UserError);
    expect(() =>
      checkMapping(headers, { Name: "name", City: "custom:x", Phone: "custom:X" }),
    ).toThrow('"Phone" and "City" are both mapped to x');
    expect(() => checkMapping(headers, { Name: "name", City: "version" })).toThrow("isn't a field");
    expect(() => checkMapping(headers, { Name: "name", City: "custom:" })).toThrow(
      'Give the custom field for "City" a name',
    );
    expect(() => checkMapping(headers, { Name: "name", City: `custom:${"x".repeat(61)}` })).toThrow(
      "too long",
    );
  });

  it("needs at least one column that says who the lead is", () => {
    expect(() => checkMapping(headers, { City: "custom:City" })).toThrow(
      "Map at least one column to a name, company, phone or email",
    );
    expect(() => checkMapping(headers, {})).toThrow(UserError);
    expect(checkMapping(headers, { Phone: "phone" }).Phone).toBe("phone");
  });
});

describe("rowMapper", () => {
  const headers = ["First", "Last", "Company", "Phone", "Email", "Status", "Country", "Notes"];
  const mapping = {
    First: "first_name",
    Last: "last_name",
    Company: "company",
    Phone: "phone",
    Email: "email",
    Status: "status",
    Country: "country",
    Notes: customTarget("Remarks"),
  };

  it("builds a lead from a row", () => {
    const toLead = rowMapper(headers, mapping, { defaultCountry: "PK" });
    expect(
      toLead(["Sara", "Khan", "Indus", "0300 1234567", "Sara@Example.com", "Won", "", "VIP"]),
    ).toEqual({
      name: "Sara Khan",
      company: "Indus",
      phone: "+923001234567",
      email: "sara@example.com",
      status: "Won",
      custom: { Remarks: "VIP" },
      review: {},
    });
  });

  it("uses the row's country for the phone, and keeps the country on the lead", () => {
    const toLead = rowMapper(headers, mapping, { defaultCountry: "PK" });
    const lead = toLead(["Emma", "", "", "(212) 736-5000", "", "", "US", ""])!;
    expect(lead.phone).toBe("+12127365000");
    expect(lead.custom).toEqual({ Country: "US" });
    expect(lead.name).toBe("Emma");
    expect(lead.status).toBe("New");
  });

  it("keeps what was typed when a phone or email can't be cleaned", () => {
    const toLead = rowMapper(headers, mapping, { defaultCountry: "PK" });
    const lead = toLead(["Ali", "", "", "call me", "ali@", "", "", ""])!;
    expect(lead.phone).toBeNull();
    expect(lead.email).toBeNull();
    expect(lead.review).toEqual({
      phone: { raw: "call me", problem: "Not a phone number" },
      email: { raw: "ali@", problem: "Not a valid email address" },
    });
  });

  it("skips a row with nothing in any mapped column", () => {
    const toLead = rowMapper(["Name", "Junk"], { Name: "name", Junk: SKIP });
    expect(toLead(["", "ignored"])).toBeNull();
    expect(toLead(["  ", ""])).toBeNull();
    expect(toLead(["Sara", ""])).toMatchObject({ name: "Sara" });
    // A row with only a custom value is still a lead.
    const withCustom = rowMapper(["Name", "City"], { Name: "name", City: "custom:City" });
    expect(withCustom(["", "Lahore"])).toMatchObject({ name: null, custom: { City: "Lahore" } });
  });

  it("copes with rows shorter than the header", () => {
    const toLead = rowMapper(headers, mapping, { defaultCountry: "PK" });
    expect(toLead(["Sara"])).toMatchObject({ name: "Sara", phone: null, custom: {} });
  });
});

describe("rowHash", () => {
  it("changes when any cell changes, and only then", () => {
    expect(rowHash(["a", "b"])).toBe(rowHash(["a", "b"]));
    expect(rowHash(["a", "b"])).not.toBe(rowHash(["a", "c"]));
    // Cell boundaries matter: ["ab", ""] is not ["a", "b"].
    expect(rowHash(["ab", ""])).not.toBe(rowHash(["a", "b"]));
  });
});
