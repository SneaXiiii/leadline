import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The import fixtures (task 4.1); fixtures/README.md describes each one. */
export const FIXTURES = [
  "clean-leads.csv",
  "messy-leads.csv",
  "messy-leads.xlsx",
  "leads-50k.csv",
  "multi-tab.xlsx",
  "google-sheets-responses.json",
] as const;
export type FixtureName = (typeof FIXTURES)[number];

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

/** Absolute path of a fixture file. */
export function fixturePath(name: FixtureName): string {
  return join(DIR, name);
}

/** A fixture's bytes. */
export function readFixture(name: FixtureName): Uint8Array {
  return new Uint8Array(readFileSync(fixturePath(name)));
}
