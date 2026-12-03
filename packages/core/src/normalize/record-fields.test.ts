import { describe, expect, it } from "vitest";
import { emailFields, phoneFields } from "./record-fields.ts";

describe("phoneFields", () => {
  it("uses the workspace's default country for local numbers", () => {
    expect(phoneFields("0300 1234567", null, "PK")).toEqual({
      phoneRaw: "0300 1234567",
      phoneE164: "+923001234567",
      phoneCountry: null,
      phoneInvalid: false,
    });
  });

  it("a record's own country overrides the workspace default", () => {
    expect(phoneFields("07911 123456", "GB", "PK")).toMatchObject({
      phoneE164: "+447911123456",
      phoneCountry: "GB",
    });
    expect(phoneFields("(212) 736-5000", "United States", "PK")).toMatchObject({
      phoneE164: "+12127365000",
      phoneCountry: "US",
    });
  });

  it("keeps an unresolvable number as typed and flags it", () => {
    expect(phoneFields("call after 5pm", null, "PK")).toEqual({
      phoneRaw: "call after 5pm",
      phoneE164: null,
      phoneCountry: null,
      phoneInvalid: true,
    });
  });

  it("a blank phone is just no phone", () => {
    expect(phoneFields("  ", null, "PK")).toEqual({
      phoneRaw: null,
      phoneE164: null,
      phoneCountry: null,
      phoneInvalid: false,
    });
  });
});

describe("emailFields", () => {
  it("keeps what was typed and stores the normalized form", () => {
    expect(emailFields(" Sara.Khan@Example.COM ")).toEqual({
      email: "Sara.Khan@Example.COM",
      emailNormalized: "sara.khan@example.com",
    });
  });

  it("an address that isn't valid has no normalized form", () => {
    expect(emailFields("sara@example")).toEqual({ email: "sara@example", emailNormalized: null });
    expect(emailFields("")).toEqual({ email: null, emailNormalized: null });
  });
});
