import { cleanEmail } from "../normalize/contact-points.ts";
import { emailFields, phoneFields } from "../normalize/record-fields.ts";
import { cleanCustomFields, type FieldDefinitionInfo } from "../schemas/custom-fields.ts";
import type { ImportTarget } from "../schemas/imports.ts";
import { contactImportRow, leadImportRow } from "../schemas/records.ts";
import { CUSTOM_FIELD_PREFIX } from "./columns.ts";

// What one sheet row means for a record (task 4.6): its values after mapping and cleaning, its
// problems, the email and phone it's matched by, and which fields it would change on a record
// that's already there. Pure: the services pass in the custom fields and the default country.

/** A row's values in the shape the record forms take; only columns with something in them. */
export interface ImportValues {
  firstName?: string;
  lastName?: string;
  companyName?: string;
  title?: string;
  email?: string;
  phone?: string;
  source?: string;
  timezone?: string;
  customFields?: Record<string, unknown>;
}
export type ImportValueKey = keyof ImportValues;

export interface RowProblem {
  field: string;
  message: string;
}

export interface PreparedRow {
  values: ImportValues;
  errors: RowProblem[];
  /** Normalised email and E.164 phone, for matching; null when blank or not valid. */
  email: string | null;
  phone: string | null;
}

export interface RowContext {
  target: ImportTarget;
  /** Column header → field key. */
  mapping: Readonly<Record<string, string>>;
  headers: readonly string[];
  custom: readonly FieldDefinitionInfo[];
  /** The workspace's country, for phones written without a country code. */
  country: string;
}

const LABELS: Record<ImportValueKey, string> = {
  firstName: "first name",
  lastName: "last name",
  companyName: "company",
  title: "job title",
  email: "email",
  phone: "phone",
  source: "source",
  timezone: "timezone",
  customFields: "custom fields",
};

/** "Ayesha Khan" → first "Ayesha", last "Khan"; "Ayesha" → first only; the rest goes last. */
export function splitFullName(name: string): { firstName: string; lastName?: string } {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return rest.length ? { firstName: first, lastName: rest.join(" ") } : { firstName: first };
}

/** Reads one row through the mapping and checks each value the way the forms do. */
export function prepareRow(cells: readonly string[], context: RowContext): PreparedRow {
  const { target, mapping, headers, custom, country } = context;
  const raw: Record<string, string> = {};
  const customRaw: Record<string, string> = {};
  headers.forEach((header, column) => {
    const key = mapping[header];
    // An apostrophe that an export added to stop a formula (see neutralizeCell) comes off again.
    const cell = (cells[column]?.trim() ?? "").replace(/^'(?=[=+\-@])/, "");
    if (!key || !cell) return;
    if (key.startsWith(CUSTOM_FIELD_PREFIX)) {
      customRaw[key.slice(CUSTOM_FIELD_PREFIX.length)] = cell;
    } else if (key === "fullName") {
      Object.assign(raw, splitFullName(cell));
    } else {
      raw[key] = cell;
    }
  });

  const errors: RowProblem[] = [];
  const schema = target === "lead" ? leadImportRow : contactImportRow;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({ field: String(issue.path[0] ?? "row"), message: issue.message });
    }
  }
  // Only the columns that had something in them: a blank cell never clears a value.
  const values: ImportValues = {};
  const checked: Record<string, unknown> = parsed.success ? parsed.data : {};
  for (const key of Object.keys(raw) as ImportValueKey[]) {
    const value = checked[key];
    if (typeof value === "string" && value !== "") Object.assign(values, { [key]: value });
  }
  if (Object.keys(customRaw).length) {
    const { values: cleaned, issues } = cleanCustomFields(custom, customRaw, {}, false);
    for (const issue of issues)
      errors.push({ field: `customFields.${issue.key}`, message: issue.message });
    values.customFields = cleaned;
  }
  return {
    values,
    errors,
    email: cleanEmail(values.email).value,
    phone: values.phone ? phoneFields(values.phone, null, country).phoneE164 : null,
  };
}

/** The problems that stop a row from becoming a new record: no name, a required field missing. */
export function newRecordProblems(
  values: ImportValues,
  target: ImportTarget,
  custom: readonly FieldDefinitionInfo[],
): RowProblem[] {
  const problems: RowProblem[] = [];
  const named = Boolean(values.firstName ?? values.lastName);
  if (target === "lead" && !named && !values.companyName) {
    problems.push({
      field: "firstName",
      message: "No name or company, so there's no lead to add.",
    });
  }
  if (target === "contact" && !named) {
    problems.push({ field: "firstName", message: "No name, so there's no contact to add." });
  }
  for (const def of custom) {
    if (def.required && values.customFields?.[def.key] === undefined) {
      problems.push({ field: `customFields.${def.key}`, message: `Enter ${def.label}.` });
    }
  }
  return problems;
}

/** What a matched record holds now, for the fields an import can change. */
export interface CurrentRecord {
  firstName: string;
  lastName: string;
  title: string | null;
  email: string | null;
  emailNormalized: string | null;
  phoneRaw: string | null;
  phoneE164: string | null;
  phoneCountry: string | null;
  customFields: Record<string, unknown>;
  /** A lead's company, or the name of the company a contact is linked to. */
  companyName: string | null;
  source?: string | null;
  timezone?: string | null;
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim() === (b ?? "").trim();
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields this row would change on `current`, in form order; empty when nothing is new. */
export function changedKeys(
  values: ImportValues,
  current: CurrentRecord,
  context: Pick<RowContext, "country">,
): ImportValueKey[] {
  const changed: ImportValueKey[] = [];
  for (const key of Object.keys(LABELS) as ImportValueKey[]) {
    const value = values[key];
    if (value === undefined) continue;
    switch (key) {
      case "email": {
        const next = emailFields(values.email);
        const unchanged = next.emailNormalized
          ? next.emailNormalized === current.emailNormalized
          : same(next.email, current.email);
        if (!unchanged) changed.push(key);
        break;
      }
      case "phone": {
        const next = phoneFields(values.phone, current.phoneCountry, context.country);
        const unchanged = next.phoneE164
          ? next.phoneE164 === current.phoneE164
          : same(next.phoneRaw, current.phoneRaw);
        if (!unchanged) changed.push(key);
        break;
      }
      case "companyName":
        if (
          (values.companyName ?? "").toLowerCase() !== (current.companyName ?? "").toLowerCase()
        ) {
          changed.push(key);
        }
        break;
      case "customFields":
        if (
          Object.entries(values.customFields ?? {}).some(
            ([k, v]) => !sameValue(v, current.customFields[k]),
          )
        ) {
          changed.push(key);
        }
        break;
      default:
        if (!same(values[key], current[key])) changed.push(key);
    }
  }
  return changed;
}

/** "email and phone", for a row's note. */
export function describeChanges(keys: readonly ImportValueKey[]): string {
  const words = keys.map((k) => LABELS[k]);
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
}
