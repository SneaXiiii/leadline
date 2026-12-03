import { describe, expect, it } from "vitest";
import { readListState, writeListState } from "./url-state.ts";

describe("list URL state", () => {
  it("round-trips search, filters, sort and columns", () => {
    const query = "q=khan&stage=lead%2Cprospect&phone=invalid&sort=name.desc&cols=name%2Cemail";
    const state = readListState(new URLSearchParams(query));
    expect(state).toEqual({
      q: "khan",
      sort: { field: "name", dir: "desc" },
      filters: { stage: ["lead", "prospect"], phone: ["invalid"] },
      cols: ["name", "email"],
    });
    expect(readListState(new URLSearchParams(writeListState(state)))).toEqual(state);
  });

  it("ignores a malformed sort and empty values", () => {
    expect(readListState(new URLSearchParams("sort=name.sideways&stage="))).toEqual({
      q: "",
      sort: undefined,
      filters: {},
      cols: undefined,
    });
  });
});
