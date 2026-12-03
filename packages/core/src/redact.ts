/** Keys whose values are personal data or secrets: always replaced in logs, at any depth up to 3. */
export const REDACTED_KEYS = [
  "phone",
  "phoneNumber",
  "mobile",
  "email",
  "name",
  "firstName",
  "lastName",
  "fullName",
  "address",
  "transcript",
  "body",
  "notes",
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
  "secret",
  "apiKey",
] as const;

// A run of 7–15 digits with phone punctuation, not part of a longer word or id (UUIDs, hashes).
const PHONE_LIKE = /(?<![\w+-])\+?\(?\d[\d\s().-]{5,}\d(?![\w-])/g;
const EMAIL_LIKE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Replaces phone numbers and email addresses inside free text. */
export function scrubText(text: string): string {
  return text.replace(EMAIL_LIKE, "[email]").replace(PHONE_LIKE, (match) => {
    if (ISO_DATE.test(match)) return match;
    const digits = match.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15 ? "[phone]" : match;
  });
}

/** Scrubs every string inside a value (objects, arrays and errors), leaving the original untouched. */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubText(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (value instanceof Error) {
    return {
      type: value.name,
      message: scrubText(value.message),
      ...(value.stack ? { stack: scrubText(value.stack) } : {}),
    };
  }
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, scrubValue(item, depth + 1)]),
  );
}
