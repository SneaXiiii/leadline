import { createSign } from "node:crypto";
import { UserError } from "@/lib/errors";
import { RateLimitError, SheetNotFoundError, type CellUpdate, type SheetProvider } from "./sheet";

export interface GoogleCredentials {
  /** The service account's address. Users share their sheet with it. */
  clientEmail: string;
  /** PEM private key from the service account's JSON key file. */
  privateKey: string;
}

/** Reads the shared service account from the environment, or null when it isn't set up. */
export function googleCredentialsFromEnv(
  env: Record<string, string | undefined> = process.env,
): GoogleCredentials | null {
  const clientEmail = env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!clientEmail || !privateKey) return null;
  // Hosting dashboards store the key on one line with literal \n in it.
  return { clientEmail, privateKey: privateKey.replaceAll("\\n", "\n") };
}

/** The spreadsheet id from a Google Sheets link, or the text itself when it already is an id. */
export function parseSheetId(linkOrId: string): string | null {
  const text = linkOrId.trim();
  const fromLink = /\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(text);
  if (fromLink) return fromLink[1];
  return /^[a-zA-Z0-9_-]{5,}$/.test(text) ? text : null;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/**
 * Google Sheets through one service account that customers share their sheet with.
 * Talks to the Sheets REST API directly; `fetch` and the clock can be swapped in tests.
 */
export class GoogleSheetProvider implements SheetProvider {
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly credentials: GoogleCredentials,
    private readonly http: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > this.now()) return this.token.value;
    const issuedAt = Math.floor(this.now() / 1000);
    const unsigned = [
      base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
      base64url(
        JSON.stringify({
          iss: this.credentials.clientEmail,
          scope: SCOPE,
          aud: TOKEN_URL,
          iat: issuedAt,
          exp: issuedAt + 3600,
        }),
      ),
    ].join(".");
    const signature = createSign("RSA-SHA256").update(unsigned).sign(this.credentials.privateKey);
    const response = await this.http(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${base64url(signature)}`,
      }),
    });
    if (!response.ok) {
      throw new Error(`Google refused the service account (${response.status})`);
    }
    const body = (await response.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expiresAt: this.now() + body.expires_in * 1000 };
    return this.token.value;
  }

  private async call<T>(sheetId: string, path: string, init?: RequestInit, tab?: string) {
    const response = await this.http(`${API}/${encodeURIComponent(sheetId)}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    if (response.ok) return (await response.json()) as T;
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after")) || 30;
      throw new RateLimitError(seconds * 1000);
    }
    if (response.status === 404) throw new SheetNotFoundError(sheetId);
    if (response.status === 403) {
      throw new UserError(
        `Leadline can't open this sheet. Share it with ${this.credentials.clientEmail} ` +
          "(Share button in Google Sheets), then try again.",
      );
    }
    // A range that names a missing tab comes back as 400 "Unable to parse range".
    if (response.status === 400 && tab) throw new SheetNotFoundError(sheetId, tab);
    throw new Error(`Google Sheets answered ${response.status}`);
  }

  async listTabs(sheetId: string): Promise<string[]> {
    const body = await this.call<{ sheets?: { properties: { title: string } }[] }>(
      sheetId,
      "?fields=sheets.properties.title",
    );
    return (body.sheets ?? []).map((sheet) => sheet.properties.title);
  }

  async readRows(sheetId: string, tab: string): Promise<string[][]> {
    const range = encodeURIComponent(quoteTab(tab));
    const body = await this.call<{ values?: unknown[][] }>(
      sheetId,
      `/values/${range}?valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`,
      undefined,
      tab,
    );
    return (body.values ?? []).map((row) => row.map((cell) => (cell == null ? "" : String(cell))));
  }

  async writeCells(sheetId: string, tab: string, updates: CellUpdate[]): Promise<void> {
    if (updates.length === 0) return;
    await this.call(
      sheetId,
      "/values:batchUpdate",
      {
        method: "POST",
        body: JSON.stringify({
          valueInputOption: "RAW",
          data: updates.map(({ row, col, value }) => ({
            range: `${quoteTab(tab)}!R${row + 1}C${col + 1}`,
            values: [[value]],
          })),
        }),
      },
      tab,
    );
  }
}

/** Tab names go in single quotes in a range; a quote inside the name is doubled. */
function quoteTab(tab: string): string {
  return `'${tab.replaceAll("'", "''")}'`;
}
