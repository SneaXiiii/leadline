import { ValidationError } from "../errors.ts";
import type { FieldDefinitionInfo } from "../schemas/custom-fields.ts";
import type { ImportTarget } from "../schemas/imports.ts";

// Which fields a sheet's columns can go into, a first guess from the column names, and the check
// on a mapping someone chose (task 4.5). Pure: the services pass in the custom fields.

/** A field a column can be imported into. */
export interface ImportField {
  /** A standard field ("email"), or "custom.<key>" for a custom field. */
  key: string;
  label: string;
  group: "standard" | "custom";
}

interface StandardField {
  key: string;
  label: string;
  /** Column names that mean this field, tidied (see `tidyHeader`). */
  names: string[];
  /** Phrases that mean this field anywhere in a column name ("Contact Email"). */
  contains?: string[];
}

const NAME_FIELDS: StandardField[] = [
  {
    key: "fullName",
    label: "Full name (split into first and last)",
    names: ["name", "full name", "contact name", "lead name", "customer name", "client name"],
    contains: ["full name"],
  },
  {
    key: "firstName",
    label: "First name",
    names: ["first name", "first", "given name", "forename", "fname"],
    contains: ["first name"],
  },
  {
    key: "lastName",
    label: "Last name",
    names: ["last name", "last", "surname", "family name", "lname"],
    contains: ["last name", "surname"],
  },
];
const EMAIL: StandardField = {
  key: "email",
  label: "Email",
  names: ["email", "e mail", "email address", "mail"],
  contains: ["email", "e mail"],
};
const PHONE: StandardField = {
  key: "phone",
  label: "Phone",
  names: ["phone", "phone number", "mobile", "mobile number", "cell", "telephone", "tel"],
  contains: ["phone", "mobile", "cell", "whatsapp"],
};
const TITLE: StandardField = {
  key: "title",
  label: "Job title",
  names: ["title", "job title", "position", "designation", "role"],
  contains: ["job title", "designation"],
};

const STANDARD_FIELDS: Record<ImportTarget, StandardField[]> = {
  lead: [
    ...NAME_FIELDS,
    {
      key: "companyName",
      label: "Company",
      names: ["company", "company name", "organisation", "organization", "business"],
      contains: ["company", "organisation", "organization"],
    },
    TITLE,
    EMAIL,
    PHONE,
    {
      key: "source",
      label: "Source",
      names: ["source", "lead source", "channel", "campaign"],
      contains: ["source"],
    },
  ],
  contact: [
    ...NAME_FIELDS,
    EMAIL,
    PHONE,
    TITLE,
    {
      key: "companyName",
      label: "Company (linked by name)",
      names: ["company", "company name", "organisation", "organization", "business", "employer"],
      contains: ["company", "organisation", "organization"],
    },
    {
      key: "timezone",
      label: "Timezone",
      names: ["timezone", "time zone", "tz"],
      contains: ["timezone", "time zone"],
    },
  ],
};

export const CUSTOM_FIELD_PREFIX = "custom.";

/** "  E-Mail Address " → "e mail address": lower case, letters and digits, single spaces. */
export function tidyHeader(header: string): string {
  return header
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** What makes two sheets "the same": their headers, tidied, in order. */
export function headersKey(headers: readonly string[]): string {
  return headers.map(tidyHeader).join("|");
}

/** The fields a column can go into for `target`: the standard ones, then its custom fields. */
export function importFields(
  target: ImportTarget,
  custom: readonly FieldDefinitionInfo[],
): ImportField[] {
  return [
    ...STANDARD_FIELDS[target].map(({ key, label }) => ({
      key,
      label,
      group: "standard" as const,
    })),
    ...custom.map((f) => ({
      key: `${CUSTOM_FIELD_PREFIX}${f.key}`,
      label: f.label,
      group: "custom" as const,
    })),
  ];
}

const words = (phrase: string) => phrase.split(" ");

/** How well a tidied header fits a field: an exact name beats a phrase found inside the header. */
function score(header: string, names: readonly string[], contains: readonly string[]): number {
  if (names.includes(header)) return 1000 + header.length;
  const tokens = new Set(words(header));
  let best = 0;
  for (const phrase of contains) {
    const parts = words(phrase);
    if (parts.every((w) => tokens.has(w))) best = Math.max(best, parts.length * 10 + phrase.length);
  }
  return best;
}

/**
 * A first guess at the mapping from the column names. Each field goes to at most one column, the
 * best fit first; full name is dropped when first or last name were found.
 */
export function guessMapping(
  headers: readonly string[],
  target: ImportTarget,
  custom: readonly FieldDefinitionInfo[],
): Record<string, string> {
  const candidates = [
    ...STANDARD_FIELDS[target].map((f) => ({
      key: f.key,
      names: f.names,
      contains: f.contains ?? [],
    })),
    ...custom.map((f) => {
      const names = [tidyHeader(f.label), tidyHeader(f.key)];
      return { key: `${CUSTOM_FIELD_PREFIX}${f.key}`, names, contains: [] };
    }),
  ];
  const fits: { header: string; key: string; score: number }[] = [];
  for (const header of headers) {
    const tidy = tidyHeader(header);
    if (!tidy) continue;
    for (const field of candidates) {
      const s = score(tidy, field.names, field.contains);
      if (s > 0) fits.push({ header, key: field.key, score: s });
    }
  }
  fits.sort((a, b) => b.score - a.score);
  const mapping: Record<string, string> = {};
  const usedFields = new Set<string>();
  for (const fit of fits) {
    if (fit.header in mapping || usedFields.has(fit.key)) continue;
    mapping[fit.header] = fit.key;
    usedFields.add(fit.key);
  }
  if (usedFields.has("fullName") && (usedFields.has("firstName") || usedFields.has("lastName"))) {
    return Object.fromEntries(Object.entries(mapping).filter(([, key]) => key !== "fullName"));
  }
  return mapping;
}

/**
 * Checks a chosen mapping against the sheet's headers and the fields for `target`; returns it
 * with the columns in sheet order. Refuses, with a reason, a column or field that doesn't exist,
 * a field chosen twice, full name with first or last name, or no name column.
 */
export function checkMapping(
  target: ImportTarget,
  mapping: Readonly<Record<string, string>>,
  headers: readonly string[],
  fields: readonly ImportField[],
): Record<string, string> {
  const labels = new Map(fields.map((f) => [f.key, f.label]));
  const columns = new Set(headers);
  const byField = new Map<string, string[]>();
  for (const [header, key] of Object.entries(mapping)) {
    if (!columns.has(header)) {
      throw new ValidationError(`There's no column called "${header}" in this sheet.`);
    }
    if (!labels.has(key)) {
      throw new ValidationError(`Column "${header}" can't be imported into "${key}".`);
    }
    byField.set(key, [...(byField.get(key) ?? []), header]);
  }
  for (const [key, chosen] of byField) {
    if (chosen.length > 1) {
      throw new ValidationError(
        `"${labels.get(key) ?? key}" is chosen for ${chosen.length} columns (${chosen.map((h) => `"${h}"`).join(", ")}). Choose it for one.`,
      );
    }
  }
  if (byField.has("fullName") && (byField.has("firstName") || byField.has("lastName"))) {
    throw new ValidationError("Choose either a full name column or first and last name, not both.");
  }
  const hasName = ["fullName", "firstName", "lastName"].some((k) => byField.has(k));
  if (target === "lead" && !hasName && !byField.has("companyName")) {
    throw new ValidationError("Choose the column with each lead's name or company.");
  }
  if (target === "contact" && !hasName) {
    throw new ValidationError("Choose the column with each contact's name.");
  }
  const ordered: Record<string, string> = {};
  for (const header of headers) {
    const key = mapping[header];
    if (key !== undefined) ordered[header] = key;
  }
  return ordered;
}
