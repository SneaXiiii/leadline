import { ValidationError } from "../errors.ts";
import {
  HttpBlockedError,
  HttpTooLargeError,
  type HttpClient,
  type HttpResponse,
} from "../providers/http.ts";

// A Google Sheet imported by its share link: the link becomes the sheet's CSV export address,
// which works without signing in when the sheet is shared as "Anyone with the link". Only the
// address built here is fetched, never the pasted link itself, and redirects may only go to
// Google's own hosts.

const GOOGLE_HOSTS = ["docs.google.com", "googleusercontent.com"] as const;
/** The same limit as an uploaded file. */
export const MAX_SHEET_BYTES = 20 * 1024 * 1024;

export interface SheetLink {
  /** "doc": an ordinary sheet; "published": one published to the web (File → Share → Publish). */
  kind: "doc" | "published";
  id: string;
  /** The tab, when the link names one. */
  gid: string | null;
}

const NOT_A_LINK = new ValidationError(
  "Paste the link to a Google Sheet. It starts with https://docs.google.com/spreadsheets/.",
);
export const NOT_SHARED_MESSAGE =
  "That sheet isn't shared by link. In Google Sheets choose Share, set General access to " +
  "“Anyone with the link”, then try again.";

/** Reads a Google Sheets link: which sheet, and which tab if it says. */
export function parseSheetLink(link: string): SheetLink {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw NOT_A_LINK;
  }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com") throw NOT_A_LINK;
  // /spreadsheets/d/<id>/…, /spreadsheets/u/1/d/<id>/…, or /spreadsheets/d/e/<published id>/…
  const match = /^\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]{10,})(?:\/|$)/.exec(url.pathname);
  const id = match?.[2];
  if (!id) throw NOT_A_LINK;
  const gidPattern = /(?:^|[&#?])gid=(\d+)/;
  const gid = url.searchParams.get("gid") ?? gidPattern.exec(url.hash)?.[1] ?? null;
  return { kind: match[1] ? "published" : "doc", id, gid: gid && /^\d+$/.test(gid) ? gid : null };
}

/** The address that downloads the sheet (or the linked tab) as CSV. */
export function sheetCsvUrl(link: SheetLink): string {
  const base = `https://docs.google.com/spreadsheets/d/${link.kind === "published" ? "e/" : ""}${link.id}`;
  const tab = link.gid ? `&gid=${link.gid}` : "";
  return link.kind === "published"
    ? `${base}/pub?output=csv${tab}`
    : `${base}/export?format=csv${tab}`;
}

function isSignInPage(response: HttpResponse): boolean {
  return response.contentType.toLowerCase().includes("text/html");
}

/** Downloads a shared Google Sheet as CSV bytes, with a clear message when that can't work. */
export async function fetchGoogleSheet(
  link: string,
  deps: { http: HttpClient },
): Promise<Uint8Array> {
  const url = sheetCsvUrl(parseSheetLink(link));
  let response: HttpResponse;
  try {
    response = await deps.http.get(url, { allowedHosts: GOOGLE_HOSTS, maxBytes: MAX_SHEET_BYTES });
  } catch (error) {
    if (error instanceof HttpBlockedError) {
      // Google sends people who may not see the sheet to its sign-in page.
      if (new URL(error.url).hostname.endsWith("accounts.google.com")) {
        throw new ValidationError(NOT_SHARED_MESSAGE);
      }
      throw new ValidationError("Google sent that link somewhere unexpected, so it was stopped.");
    }
    if (error instanceof HttpTooLargeError) {
      throw new ValidationError("That sheet is too big to import (over 20 MB). Split it up first.");
    }
    throw new ValidationError(
      "Google Sheets didn't answer. Try again, or download the sheet as .xlsx and upload that.",
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new ValidationError(NOT_SHARED_MESSAGE);
  }
  if (response.status === 404) {
    throw new ValidationError("That sheet couldn't be found. Check the link and try again.");
  }
  if (response.status !== 200) {
    throw new ValidationError(
      "Google Sheets didn't answer. Try again, or download the sheet as .xlsx and upload that.",
    );
  }
  if (isSignInPage(response)) throw new ValidationError(NOT_SHARED_MESSAGE);
  return response.body;
}
