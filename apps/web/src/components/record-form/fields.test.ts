import { describe, expect, test } from "vitest";
import { clashFormValues, CREATE_SCHEMAS, formDefaults, toMinor, toPayload } from "./fields.ts";

describe("record form values", () => {
  test.each([
    ["", null],
    ["250000", 25_000_000],
    ["1,500.5", 150_050],
    ["0.99", 99],
    ["-5", Number.NaN],
    ["12.345", Number.NaN],
    ["lots", Number.NaN],
  ])("toMinor(%j) is %j", (input, expected) => {
    expect(toMinor(input)).toEqual(expected);
  });

  test("blank text is sent for the schema to clear; blank links clear; blank choices are left out", () => {
    const payload = toPayload("deal", {
      name: "Pilot",
      accountId: "",
      contactId: "",
      stageId: "",
      amountMinor: "1,000",
      currency: "",
      expectedCloseDate: "",
    });
    expect(payload).toEqual({
      name: "Pilot",
      accountId: null,
      contactId: null,
      amountMinor: 100_000,
      expectedCloseDate: null,
    });
    expect(CREATE_SCHEMAS.deal.safeParse(payload).success).toBe(true);
  });

  test("only the changed fields go into an update", () => {
    expect(toPayload("contact", { firstName: "Sara", title: "CEO" }, new Set(["title"]))).toEqual({
      title: "CEO",
    });
  });

  test("a record becomes form values, money in major units", () => {
    expect(
      formDefaults("deal", {
        name: "Pilot",
        accountId: null,
        amountMinor: 150_050,
        expectedCloseDate: "2027-01-31",
      }),
    ).toMatchObject({
      name: "Pilot",
      accountId: "",
      amountMinor: "1500.5",
      expectedCloseDate: "2027-01-31",
    });
    expect(formDefaults("contact", { phoneRaw: "0300 1234567" }).phone).toBe("0300 1234567");
  });

  test("someone else's saved values become form values (task 5.4)", () => {
    expect(
      clashFormValues("deal", [
        { field: "amountMinor", theirs: 250_000 },
        { field: "expectedCloseDate", theirs: null },
        { field: "customFields.budget_band", theirs: 3 },
      ]),
    ).toEqual({ amountMinor: "2500", expectedCloseDate: "", cf__budget_band: "3" });
    expect(clashFormValues("contact", [{ field: "phone", theirs: "0300 7654321" }])).toEqual({
      phone: "0300 7654321",
    });
  });

  test("the form uses the services' own rules", () => {
    const result = CREATE_SCHEMAS.contact.safeParse(toPayload("contact", {}));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Enter a first or last name.");
  });
});
