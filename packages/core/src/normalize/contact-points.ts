import {
  getCountries,
  parsePhoneNumberFromString,
  type CountryCode,
  type PhoneNumber,
} from "libphonenumber-js";

/**
 * Phone and email normalization (task 2.2). Shared by manual entry, imports and matching.
 *
 * Phone and email cleanup. A value either comes out in the one format the database accepts
 * (E.164 phone, lowercase email) or is flagged for a person to review. Nothing is guessed.
 */
export interface Cleaned {
  /** The cleaned value, or null when the cell was blank or couldn't be resolved. */
  value: string | null;
  /** Why the value needs review. Null when it is fine or blank. */
  problem: string | null;
}

const BLANK: Cleaned = { value: null, problem: null };
const flag = (problem: string): Cleaned => ({ value: null, problem });

const COUNTRY_CODES = new Set<string>(getCountries());
const COUNTRY_ALIASES: Record<string, CountryCode> = {
  usa: "US",
  "u.s.": "US",
  "u.s.a.": "US",
  america: "US",
  uk: "GB",
  "u.k.": "GB",
  britain: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  uae: "AE",
  "u.a.e.": "AE",
  emirates: "AE",
  ksa: "SA",
  russia: "RU",
  turkey: "TR",
  "south korea": "KR",
  korea: "KR",
  vietnam: "VN",
};

let countryNames: Map<string, CountryCode> | undefined;

/** English country names -> ISO code, built once from the runtime's own list. */
function namesToCodes(): Map<string, CountryCode> {
  if (!countryNames) {
    const display = new Intl.DisplayNames(["en"], { type: "region" });
    countryNames = new Map();
    for (const code of getCountries()) {
      const name = display.of(code);
      if (name) countryNames.set(name.toLowerCase(), code);
    }
    for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) countryNames.set(alias, code);
  }
  return countryNames;
}

/** Reads a country cell: an ISO code ("PK") or an English name ("Pakistan", "UK"). */
export function parseCountry(value: string | null | undefined): CountryCode | null {
  const text = value?.trim();
  if (!text) return null;
  const upper = text.toUpperCase();
  if (COUNTRY_CODES.has(upper)) return upper as CountryCode;
  return namesToCodes().get(text.toLowerCase()) ?? null;
}

/** Every country the phone cleanup understands, as code and English name, sorted by name. */
export function countryOptions(): { code: CountryCode; name: string }[] {
  const display = new Intl.DisplayNames(["en"], { type: "region" });
  return getCountries()
    .map((code) => ({ code, name: display.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface PhoneContext {
  /** The workspace's or the import's default country. */
  defaultCountry?: string | null;
  /** The row's own country cell, which beats the default. */
  country?: string | null;
}

/**
 * Turns a phone cell into E.164.
 *
 * - A number written with `+` (or `00`) carries its own country, whatever the row says.
 * - Otherwise the row's country is used, then the default country.
 * - Anything that isn't one valid number for that country is flagged, never guessed.
 */
export function cleanPhone(raw: string | null | undefined, context: PhoneContext = {}): Cleaned {
  const text = raw?.trim();
  if (!text) return BLANK;

  // Excel shows long numbers as 3.00123E+09; the digits are gone, so there is nothing to fix.
  if (/^\d(\.\d+)?e\+?\d+$/i.test(text)) return flag("Looks like a number Excel shortened");
  if (/[a-z]/i.test(text.replace(/\b(ext|x)\.?\s*\d+$/i, ""))) return flag("Not a phone number");
  if (/[/;,|&]/.test(text)) return flag("More than one number in the cell");

  const digits = text.replace(/\D/g, "");
  if (digits.length < 7) return flag("Too short to be a phone number");
  if (digits.length > 15) return flag("Too long to be a phone number");

  if (text.startsWith("+")) {
    return valid(parsePhoneNumberFromString(text)) ?? flag("Not a valid international number");
  }

  const country = parseCountry(context.country) ?? parseCountry(context.defaultCountry);
  if (!country) {
    return flag("No country code, and no default country is set");
  }

  const local = valid(parsePhoneNumberFromString(text, country));
  // "447911123456" under a Pakistan default can read as a local number and as a UK one.
  // When both readings are valid and differ, a person has to decide.
  if (!/^[0(]/.test(text)) {
    const international = valid(parsePhoneNumberFromString(`+${digits}`));
    if (local && international && local.value !== international.value) {
      return flag("Could be a local or an international number");
    }
  }
  return local ?? flag(`Not a valid number for ${country}`);
}

function valid(number: PhoneNumber | undefined): Cleaned | null {
  return number?.isValid() ? { value: number.number, problem: null } : null;
}

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

/** Trims and lowercases an email cell. Anything that isn't one address is flagged. */
export function cleanEmail(raw: string | null | undefined): Cleaned {
  let text = raw?.trim();
  if (!text) return BLANK;
  text = text.replace(/^mailto:/i, "").trim();
  // "Sara Khan <sara@example.com>"
  const bracketed = /^[^<>]*<([^<>]+)>$/.exec(text);
  if (bracketed?.[1]) text = bracketed[1].trim();

  if ((text.match(/@/g) ?? []).length > 1) return flag("More than one address in the cell");
  if (!EMAIL.test(text) || text.includes("..")) return flag("Not a valid email address");
  return { value: text.toLowerCase(), problem: null };
}
