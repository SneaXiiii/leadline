import { describe, expect, test } from "vitest";
import { caseUpdate, contactUpdate, leadUpdate } from "./records.ts";

const id = "01938000-0000-7000-8000-000000000001";

describe("update schemas", () => {
  test("only carry the fields that were sent", () => {
    expect(contactUpdate.parse({ id, title: "CEO" })).toEqual({ id, title: "CEO" });
    expect(leadUpdate.parse({ id, status: "contacted" })).toEqual({ id, status: "contacted" });
    expect(caseUpdate.parse({ id, subject: "Refund" })).toEqual({ id, subject: "Refund" });
  });
});
