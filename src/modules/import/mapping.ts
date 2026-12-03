import { createHash } from "node:crypto";
import type { LeadReview } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { cleanEmail, cleanPhone } from "@/modules/leads/contact";

/**
 * Column mapping: which sheet column feeds which lead field. A mapping is
 * `{ [header]: target }`, where a target is a lead field below, `custom:<field name>` to keep
 * the column as a custom field, or `skip` to leave it out.
 */
export const LEAD_FIELDS = [
  { id: "name", label: "Name" },
  { id: "first_name", label: "First name" },
  { id: "last_name", label: "Last name" },
  { id: "company", label: "Company" },
  { id: "phone", label: "Phone" },
  { id: "email", label: "Email" },
  { id: "status", label: "Status" },
  { id: "country", label: "Country (for phone numbers)" },
] as const;

export type LeadFieldId = (typeof LEAD_FIELDS)[number]["id"];
export type ColumnMapping = Record<string, string>;

export const SKIP = "skip";
const CUSTOM = "custom:";
const FIELD_IDS = new Set<string>(LEAD_FIELDS.map((field) => field.id));

export const customTarget = (name: string) => `${CUSTOM}${name}`;
export const isLeadField = (target: string): target is LeadFieldId => FIELD_IDS.has(target);
export const customName = (target: string) =>
  target.startsWith(CUSTOM) ? target.slice(CUSTOM.length).trim() : null;

/** Header words that give a column away, most specific first. */
const HEADER_HINTS: [LeadFieldId, RegExp][] = [
  ["email", /e ?mail/],
  ["first_name", /^(first|given) ?name$|^first$/],
  ["last_name", /^(last|family) ?name$|^surname$|^last$/],
  ["phone", /phone|mobile|^cell|^tel\b|telephone|whats ?app|contact (no|num)|^number$|^contact$/],
  ["name", /^(full |lead |customer |client |contact )?name$|^(customer|client|lead)$/],
  ["company", /company|organi[sz]ation|business|^firm$|^account$/],
  ["status", /^(lead )?(status|stage)$/],
  ["country", /^country( code)?$/],
];

const normalize = (header: string) =>
  header
    .toLowerCase()
    .replace(/[_\-.#:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A first guess at the mapping, for the wizard to show.
 *
 * - A column mapped before in this workspace keeps the choice made then.
 * - Otherwise the header decides ("Mobile no." is the phone), then the values (a column
 *   full of addresses is the email).
 * - Everything else is kept as a custom field under its own header, never dropped.
 */
export function guessMapping(
  headers: string[],
  sampleRows: string[][] = [],
  remembered: ColumnMapping = {},
): ColumnMapping {
  const mapping: ColumnMapping = {};
  const taken = new Set<string>();
  const take = (header: string, target: string) => {
    mapping[header] = target;
    if (isLeadField(target)) taken.add(target);
  };

  for (const header of headers) {
    const before = remembered[header];
    if (!before) continue;
    if (before === SKIP || customName(before)) take(header, before);
    else if (isLeadField(before) && !taken.has(before)) take(header, before);
  }
  for (const [field, pattern] of HEADER_HINTS) {
    if (taken.has(field)) continue;
    const header = headers.find((h) => !mapping[h] && pattern.test(normalize(h)));
    if (header) take(header, field);
  }
  headers.forEach((header, column) => {
    if (mapping[header]) return;
    const values = sampleRows.map((row) => row[column] ?? "").filter((value) => value !== "");
    const mostly = (test: (value: string) => boolean) =>
      values.length > 0 && values.filter(test).length / values.length >= 0.6;
    if (!taken.has("email") && mostly((value) => /^\S+@\S+\.\S+$/.test(value))) {
      take(header, "email");
    } else if (
      // Only a column nobody named: a named column of long numbers could be an order id.
      !taken.has("phone") &&
      /^Column [A-Z]+$/.test(header) &&
      mostly((value) => /^[+(]?[\d\s().-]{7,20}$/.test(value))
    ) {
      take(header, "phone");
    } else {
      take(header, customTarget(header));
    }
  });
  // A full name makes first and last name columns redundant, but both ways work.
  return mapping;
}

/**
 * Checks a mapping the user submitted against the sheet's headers and returns it tidied:
 * every header present, unknown headers ignored. Throws UserError for a mapping that
 * can't produce leads.
 */
export function checkMapping(headers: string[], submitted: ColumnMapping): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Map<string, string>();
  for (const header of headers) {
    const target = (submitted[header] ?? SKIP).trim() || SKIP;
    const custom = customName(target);
    if (target !== SKIP && !isLeadField(target) && custom === null) {
      throw new UserError(`"${header}" is mapped to something that isn't a field.`);
    }
    if (custom === "") throw new UserError(`Give the custom field for "${header}" a name.`);
    if (custom && custom.length > 60) {
      throw new UserError(`The custom field name for "${header}" is too long.`);
    }
    const key = custom !== null ? `${CUSTOM}${custom.toLowerCase()}` : target;
    if (target !== SKIP) {
      const other = used.get(key);
      if (other) {
        const label = custom ?? LEAD_FIELDS.find((field) => field.id === target)!.label;
        throw new UserError(`"${other}" and "${header}" are both mapped to ${label}. Pick one.`);
      }
      used.set(key, header);
    }
    mapping[header] = custom !== null ? customTarget(custom) : target;
  }
  const identifying = ["name", "first_name", "last_name", "company", "phone", "email"];
  if (!identifying.some((field) => used.has(field))) {
    throw new UserError("Map at least one column to a name, company, phone or email.");
  }
  return mapping;
}

export interface MappedLead {
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  custom: Record<string, string>;
  review: LeadReview;
}

/** Turns one sheet row into a lead, or null when the row has nothing in any mapped column. */
export type RowMapper = (values: string[]) => MappedLead | null;

export function rowMapper(
  headers: string[],
  mapping: ColumnMapping,
  options: { defaultCountry?: string | null } = {},
): RowMapper {
  const columns: Partial<Record<LeadFieldId, number>> = {};
  const customs: [index: number, name: string][] = [];
  headers.forEach((header, index) => {
    const target = mapping[header] ?? SKIP;
    if (isLeadField(target)) columns[target] = index;
    const custom = customName(target);
    if (custom) customs.push([index, custom]);
    // The country column is used to read the phone, and kept so the lead still shows it.
    if (target === "country") customs.push([index, header]);
  });
  const cell = (values: string[], field: LeadFieldId) => {
    const index = columns[field];
    return index === undefined ? "" : (values[index] ?? "").trim();
  };

  return (values) => {
    const custom: Record<string, string> = {};
    for (const [index, name] of customs) {
      const value = (values[index] ?? "").trim();
      if (value) custom[name] = value;
    }
    const fullName =
      cell(values, "name") ||
      [cell(values, "first_name"), cell(values, "last_name")].filter(Boolean).join(" ");
    const company = cell(values, "company");
    const rawPhone = cell(values, "phone");
    const rawEmail = cell(values, "email");
    const status = cell(values, "status");
    if (!fullName && !company && !rawPhone && !rawEmail && !status && !Object.keys(custom).length) {
      return null;
    }

    const phone = cleanPhone(rawPhone, {
      defaultCountry: options.defaultCountry,
      country: cell(values, "country"),
    });
    const email = cleanEmail(rawEmail);
    const review: LeadReview = {};
    if (phone.problem) review.phone = { raw: rawPhone, problem: phone.problem };
    if (email.problem) review.email = { raw: rawEmail, problem: email.problem };

    return {
      name: fullName || null,
      company: company || null,
      phone: phone.value,
      email: email.value,
      status: status || "New",
      custom,
      review,
    };
  };
}

/** A fingerprint of a row's cells, kept to spot edits made in the sheet later. */
export function rowHash(values: string[]): string {
  return createHash("sha1").update(JSON.stringify(values)).digest("hex");
}
