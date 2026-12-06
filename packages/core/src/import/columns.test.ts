import { describe, expect, test } from "vitest";
import type { FieldDefinitionInfo } from "../schemas/custom-fields.ts";
import { checkMapping, guessMapping, headersKey, importFields, tidyHeader } from "./columns.ts";

const budget: FieldDefinitionInfo = {
  key: "budget_band",
  label: "Budget band",
  type: "text",
  options: [],
  required: false,
};

describe("guessing a mapping from column names (task 4.5)", () => {
  test("the clean sheet's columns", () => {
    const headers = ["First name", "Last name", "Company", "Email", "Phone", "City", "Source"];
    expect(guessMapping([...headers, "Created"], "lead", [])).toEqual({
      "First name": "firstName",
      "Last name": "lastName",
      Company: "companyName",
      Email: "email",
      Phone: "phone",
      Source: "source",
    });
  });

  test("the messy CSV's odd spelling and case", () => {
    const headers = ["First Name", "LAST NAME", "Company", "E-mail", "Mobile #", "Date added"];
    expect(guessMapping(headers, "lead", [])).toEqual({
      "First Name": "firstName",
      "LAST NAME": "lastName",
      Company: "companyName",
      "E-mail": "email",
      "Mobile #": "phone",
    });
  });

  test("a two-row merged header read as one", () => {
    const headers = ["Name First", "Name Last", "Contact Email", "Contact Phone", "Company"];
    expect(guessMapping([...headers, "Notes"], "lead", [])).toEqual({
      "Name First": "firstName",
      "Name Last": "lastName",
      "Contact Email": "email",
      "Contact Phone": "phone",
      Company: "companyName",
    });
  });

  test("a contact list with one name column", () => {
    const headers = ["Full name", "Email", "Phone", "Company", "Job title"];
    expect(guessMapping(headers, "contact", [])).toEqual({
      "Full name": "fullName",
      Email: "email",
      Phone: "phone",
      Company: "companyName",
      "Job title": "title",
    });
  });

  test("custom fields by label; each field once; generic words don't match inside names", () => {
    const headers = ["Name", "First name", "Email", "Work email", "Budget Band", "Last contacted"];
    expect(guessMapping(headers, "lead", [budget])).toEqual({
      "First name": "firstName",
      Email: "email",
      "Budget Band": "custom.budget_band",
    });
  });
});

describe("checking a chosen mapping", () => {
  const headers = ["Name", "First", "Last", "Email", "Org", "Phone 1", "Phone 2"];
  const leadFields = importFields("lead", [budget]);
  const contactFields = importFields("contact", []);

  test("a good mapping comes back in sheet order", () => {
    expect(
      checkMapping(
        "lead",
        { Email: "email", Org: "custom.budget_band", Name: "fullName" },
        headers,
        leadFields,
      ),
    ).toEqual({ Name: "fullName", Email: "email", Org: "custom.budget_band" });
    expect(checkMapping("lead", { Org: "companyName" }, headers, leadFields)).toEqual({
      Org: "companyName",
    });
  });

  test("refusals, each with a reason", () => {
    const refusals: [Record<string, string>, string][] = [
      [{ Missing: "email", Name: "fullName" }, 'There\'s no column called "Missing"'],
      [
        { Name: "fullName", Email: "nonsense" },
        'Column "Email" can\'t be imported into "nonsense"',
      ],
      [
        { Name: "fullName", "Phone 1": "phone", "Phone 2": "phone" },
        '"Phone" is chosen for 2 columns',
      ],
      [
        { Name: "fullName", First: "firstName" },
        "either a full name column or first and last name",
      ],
      [{ Email: "email" }, "each lead's name or company"],
    ];
    for (const [mapping, reason] of refusals) {
      expect(() => checkMapping("lead", mapping, headers, leadFields)).toThrow(reason);
    }
    // A contact needs a name; a company alone isn't enough.
    expect(() => checkMapping("contact", { Org: "companyName" }, headers, contactFields)).toThrow(
      "each contact's name",
    );
    // Lead-only fields aren't offered for contacts.
    expect(() =>
      checkMapping("contact", { Name: "fullName", Org: "source" }, headers, contactFields),
    ).toThrow("can't be imported");
  });
});

test("headers are compared tidied, in order", () => {
  expect(tidyHeader("  E-Mail Address ")).toBe("e mail address");
  expect(tidyHeader("Société")).toBe("societe");
  expect(headersKey(["First Name ", "E-mail"])).toBe(headersKey(["first name", "E MAIL"]));
  expect(headersKey(["Email", "Name"])).not.toBe(headersKey(["Name", "Email"]));
});
