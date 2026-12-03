import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/errors";
import {
  googleCredentialsFromEnv,
  GoogleSheetProvider,
  parseSheetId,
  RateLimitError,
  SheetNotFoundError,
} from ".";

// The real provider, with Google's servers replaced by a function that records each request.
// Reading a real test sheet is the staging check for task 1.7.

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const credentials = { clientEmail: "leadline@project.iam.gserviceaccount.com", privateKey };

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeGoogle(
  respond: (call: Call) => { status?: number; body?: unknown; headers?: Record<string, string> },
) {
  const calls: Call[] = [];
  const http = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? String(init.body) : "",
    };
    calls.push(call);
    if (call.url === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: `token-${calls.length}`, expires_in: 3600 });
    }
    const { status = 200, body = {}, headers } = respond(call);
    return Response.json(body, { status, headers });
  }) as typeof fetch;
  return { calls, http };
}

describe("GoogleSheetProvider", () => {
  it("signs in as the service account with a signed request, once", async () => {
    let now = Date.parse("2026-11-12T10:00:00Z");
    const { calls, http } = fakeGoogle(() => ({ body: { sheets: [] } }));
    const provider = new GoogleSheetProvider(credentials, http, () => now);

    await provider.listTabs("sheet1");
    await provider.listTabs("sheet1");
    const tokenCalls = calls.filter((call) => call.url.includes("oauth2"));
    expect(tokenCalls).toHaveLength(1);

    const params = new URLSearchParams(tokenCalls[0].body);
    expect(params.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    const [header, claims, signature] = params.get("assertion")!.split(".");
    const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decode(claims)).toEqual({
      iss: credentials.clientEmail,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: now / 1000,
      exp: now / 1000 + 3600,
    });
    // The signature is really made with the service account's key.
    const verified = createVerify("RSA-SHA256")
      .update(`${header}.${claims}`)
      .verify(publicKey, Buffer.from(signature, "base64url"));
    expect(verified).toBe(true);
    expect(calls[1].headers.Authorization).toBe("Bearer token-1");

    // An hour later the token has run out and a new one is fetched.
    now += 3600_000;
    await provider.listTabs("sheet1");
    expect(calls.filter((call) => call.url.includes("oauth2"))).toHaveLength(2);
  });

  it("lists tabs", async () => {
    const { calls, http } = fakeGoogle(() => ({
      body: {
        sheets: [{ properties: { title: "Leads" } }, { properties: { title: "Old leads" } }],
      },
    }));
    const provider = new GoogleSheetProvider(credentials, http);
    expect(await provider.listTabs("abc-123")).toEqual(["Leads", "Old leads"]);
    expect(calls[1].url).toBe(
      "https://sheets.googleapis.com/v4/spreadsheets/abc-123?fields=sheets.properties.title",
    );
  });

  it("reads rows as text, as the sheet shows them", async () => {
    const { calls, http } = fakeGoogle(() => ({
      body: {
        values: [
          ["Name", "Phone", "Budget"],
          ["Sara", "0300 1234567", 5000],
          ["Emma"],
          [],
          ["Ali", null, "1,000"],
        ],
      },
    }));
    const provider = new GoogleSheetProvider(credentials, http);
    expect(await provider.readRows("abc", "Bob's leads")).toEqual([
      ["Name", "Phone", "Budget"],
      ["Sara", "0300 1234567", "5000"],
      ["Emma"],
      [],
      ["Ali", "", "1,000"],
    ]);
    // The tab name is quoted, with the apostrophe doubled, and formatted values are asked for.
    expect(decodeURIComponent(calls[1].url)).toBe(
      "https://sheets.googleapis.com/v4/spreadsheets/abc/values/'Bob''s leads'" +
        "?valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS",
    );
    const empty = new GoogleSheetProvider(credentials, fakeGoogle(() => ({ body: {} })).http);
    expect(await empty.readRows("abc", "Leads")).toEqual([]);
  });

  it("writes cells in one batch", async () => {
    const { calls, http } = fakeGoogle(() => ({ body: {} }));
    const provider = new GoogleSheetProvider(credentials, http);
    await provider.writeCells("abc", "Leads", [
      { row: 1, col: 2, value: "Won" },
      { row: 0, col: 5, value: "crm_id" },
    ]);
    expect(calls[1]).toMatchObject({
      method: "POST",
      url: "https://sheets.googleapis.com/v4/spreadsheets/abc/values:batchUpdate",
    });
    expect(JSON.parse(calls[1].body)).toEqual({
      valueInputOption: "RAW",
      data: [
        { range: "'Leads'!R2C3", values: [["Won"]] },
        { range: "'Leads'!R1C6", values: [["crm_id"]] },
      ],
    });
    await provider.writeCells("abc", "Leads", []);
    expect(calls).toHaveLength(2);
  });

  it("turns Google's errors into ones the app understands", async () => {
    const failing = (status: number, headers?: Record<string, string>) =>
      new GoogleSheetProvider(credentials, fakeGoogle(() => ({ status, headers })).http);

    await expect(failing(404).listTabs("gone")).rejects.toBeInstanceOf(SheetNotFoundError);
    await expect(failing(400).readRows("abc", "No such tab")).rejects.toThrow(
      'Tab "No such tab" not found',
    );
    // Not shared with the service account: the message says who to share it with.
    const notShared = failing(403).listTabs("private");
    await expect(notShared).rejects.toBeInstanceOf(UserError);
    await expect(notShared).rejects.toThrow(`Share it with ${credentials.clientEmail}`);

    await expect(
      failing(429, { "retry-after": "7" }).readRows("abc", "Leads"),
    ).rejects.toMatchObject({ name: "RateLimitError", retryAfterMs: 7000 });
    await expect(
      failing(429).writeCells("abc", "Leads", [{ row: 0, col: 0, value: "x" }]),
    ).rejects.toBeInstanceOf(RateLimitError);
    await expect(failing(500).listTabs("abc")).rejects.toThrow("Google Sheets answered 500");
  });

  it("says so when Google refuses the service account itself", async () => {
    const http = (async () =>
      Response.json({ error: "invalid_grant" }, { status: 400 })) as typeof fetch;
    await expect(new GoogleSheetProvider(credentials, http).listTabs("abc")).rejects.toThrow(
      "Google refused the service account (400)",
    );
  });
});

describe("parseSheetId", () => {
  it.each([
    ["https://docs.google.com/spreadsheets/d/1AbC_dEf-123/edit#gid=0", "1AbC_dEf-123"],
    ["https://docs.google.com/spreadsheets/d/1AbC_dEf-123/edit?usp=sharing", "1AbC_dEf-123"],
    ["https://docs.google.com/spreadsheets/u/1/d/1AbC_dEf-123/", "1AbC_dEf-123"],
    ["  1AbC_dEf-123  ", "1AbC_dEf-123"],
    ["demo-leads", "demo-leads"],
  ])("reads %j", (input, id) => {
    expect(parseSheetId(input)).toBe(id);
  });

  it.each(["", "not a link", "https://example.com/sheet", "abc"])("refuses %j", (input) => {
    expect(parseSheetId(input)).toBeNull();
  });
});

describe("googleCredentialsFromEnv", () => {
  it("needs both variables, and unfolds a key stored on one line", () => {
    expect(googleCredentialsFromEnv({})).toBeNull();
    expect(googleCredentialsFromEnv({ GOOGLE_SERVICE_ACCOUNT_EMAIL: "a@b.c" })).toBeNull();
    expect(
      googleCredentialsFromEnv({
        GOOGLE_SERVICE_ACCOUNT_EMAIL: "a@b.c",
        GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:
          "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",
      }),
    ).toEqual({
      clientEmail: "a@b.c",
      privateKey: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
    });
  });
});
