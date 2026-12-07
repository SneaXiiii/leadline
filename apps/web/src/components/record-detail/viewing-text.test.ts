import { expect, test } from "vitest";
import { viewingText } from "./viewing-text.ts";

test.each([
  [[], ""],
  [["Sara"], "Sara is viewing"],
  [["Ali", "Sara"], "Ali and Sara are viewing"],
  [["Ali", "Hina", "Sara"], "Ali, Hina and Sara are viewing"],
])("viewingText(%j) is %j", (names, text) => {
  expect(viewingText(names)).toBe(text);
});
