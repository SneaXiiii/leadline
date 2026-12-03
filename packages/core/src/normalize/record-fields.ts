import { cleanEmail, cleanPhone, parseCountry } from "./contact-points.ts";

export interface PhoneFields {
  phoneRaw: string | null;
  phoneE164: string | null;
  phoneCountry: string | null;
  phoneInvalid: boolean;
}

/**
 * The phone columns a record stores. The number is read with the record's own country if it
 * has one, otherwise the workspace's default. What was typed is always kept; a number that can't
 * be resolved is stored as typed and flagged for a person to check, never guessed.
 */
export function phoneFields(
  raw: string | null | undefined,
  recordCountry: string | null | undefined,
  workspaceCountry: string,
): PhoneFields {
  const phoneRaw = raw?.trim() ? raw.trim() : null;
  const phoneCountry = parseCountry(recordCountry);
  if (!phoneRaw) return { phoneRaw: null, phoneE164: null, phoneCountry, phoneInvalid: false };
  const cleaned = cleanPhone(phoneRaw, { defaultCountry: workspaceCountry, country: phoneCountry });
  return { phoneRaw, phoneE164: cleaned.value, phoneCountry, phoneInvalid: cleaned.value === null };
}

export interface EmailFields {
  email: string | null;
  emailNormalized: string | null;
}

/** The email columns a record stores: as typed, and normalized (null if it isn't one address). */
export function emailFields(raw: string | null | undefined): EmailFields {
  const email = raw?.trim() ? raw.trim() : null;
  return { email, emailNormalized: cleanEmail(email).value };
}
