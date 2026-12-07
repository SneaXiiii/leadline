import { readFixture } from "@leadline/testing";
import { describe, expect, test } from "vitest";
import { ValidationError } from "../errors.ts";
import { ReplayHttpClient, type RecordedResponse } from "../providers/http.ts";
import { fetchGoogleSheet, NOT_SHARED_MESSAGE } from "./google-sheets.ts";
import { parseCsv } from "./parse.ts";

// Task 4.3 with recorded responses (packages/testing/fixtures/google-sheets-responses.json).
const { responses } = JSON.parse(
  new TextDecoder().decode(readFixture("google-sheets-responses.json")),
) as { responses: Record<string, RecordedResponse> };
const http = () => new ReplayHttpClient(responses);

describe("Google Sheets by share link (task 4.3)", () => {
  test("a sheet shared by link downloads as CSV and parses", async () => {
    const client = http();
    const bytes = await fetchGoogleSheet(
      "https://docs.google.com/spreadsheets/d/1SharedSheet_abcdefghij/edit#gid=0",
      { http: client },
    );
    const table = parseCsv(bytes);
    expect(table.headers).toEqual(["First name", "Last name", "Company", "Email", "Phone"]);
    expect(table.rows.map((r) => r.cells[0])).toEqual(["Amna", "Zubair", "Sana"]);
    // Only Google was asked: the export address, then where it redirected.
    expect(client.requests).toEqual([
      "https://docs.google.com/spreadsheets/d/1SharedSheet_abcdefghij/export?format=csv&gid=0",
      "https://doc-0c-6k-sheets.googleusercontent.com/export/l5l039s6ni5uumqbsj9o11lmdc/1SharedSheet_abcdefghij?format=csv&gid=0",
    ]);
  });

  test("a sheet published to the web works the same way", async () => {
    const bytes = await fetchGoogleSheet(
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vPublishedSheet_abcdef/pubhtml",
      { http: http() },
    );
    expect(parseCsv(bytes).rows).toHaveLength(3);
  });

  test("a sheet that isn't shared by link gets a clear error", async () => {
    const client = http();
    await expect(
      fetchGoogleSheet(
        "https://docs.google.com/spreadsheets/d/1PrivateSheet_abcdefghij/edit?usp=sharing",
        { http: client },
      ),
    ).rejects.toThrow(NOT_SHARED_MESSAGE);
    // The sign-in page itself is never requested.
    expect(client.requests.some((u) => u.includes("accounts.google.com"))).toBe(false);
  });

  test("a missing sheet, and a redirect away from Google, are refused", async () => {
    await expect(
      fetchGoogleSheet("https://docs.google.com/spreadsheets/d/1MissingSheet_abcdefghij/edit", {
        http: http(),
      }),
    ).rejects.toThrow("That sheet couldn't be found.");
    const client = http();
    await expect(
      fetchGoogleSheet("https://docs.google.com/spreadsheets/d/1Redirects_Elsewhere_ab/edit", {
        http: client,
      }),
    ).rejects.toThrow(ValidationError);
    expect(client.requests).toHaveLength(1);
  });
});
