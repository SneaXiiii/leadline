import {
  accountCreate,
  caseCreate,
  cleanCustomFields,
  contactCreate,
  dealCreate,
  LEAD_STATUSES,
  leadCreate,
  LIFECYCLE_STAGES,
  type FieldDefinitionInfo,
  type ListType,
} from "@leadline/core/schemas";
import type { z } from "zod";
import { labelOf } from "@/lib/format.ts";

// One description of each record type's form, used by quick-add (create) and the detail pages'
// edit dialog. Form values are strings; toPayload turns them into what the services accept, and
// the same Zod schemas the services use check them before anything is sent.

interface Base {
  name: string;
  label: string;
  /** Shown only when editing (e.g. a deal's stage: new deals start in the first stage). */
  editOnly?: true;
}
export type FieldSpec = Base &
  (
    | { kind: "text" | "email" | "tel" | "url"; autoComplete?: string; required?: true }
    | { kind: "textarea" }
    | { kind: "date" }
    | { kind: "money" }
    | { kind: "currency" }
    | { kind: "choice"; choices: readonly string[] }
    /** Choices this workspace defines (stages, statuses, priorities), from the list's filters. */
    | { kind: "setting"; list: ListType; filter: string }
    | { kind: "record"; recordType: ListType }
    /** One of the workspace's custom fields (task 2.8), named `cf__<key>`. */
    | { kind: "custom"; def: FieldDefinitionInfo }
  );

export type FormValues = Record<string, string>;

/** Each record type's name, as a heading or label word ("Company" for accounts). */
export const TYPE_NAMES: Record<ListType, string> = {
  contact: "Contact",
  account: "Company",
  lead: "Lead",
  deal: "Deal",
  case: "Case",
};

/** Every IANA timezone, for a contact's callbacks. */
const TIMEZONES = Intl.supportedValuesOf("timeZone");

const phone: FieldSpec = { name: "phone", label: "Phone", kind: "tel", autoComplete: "off" };

export const FORM_FIELDS: Record<ListType, FieldSpec[]> = {
  contact: [
    { name: "firstName", label: "First name", kind: "text", autoComplete: "off" },
    { name: "lastName", label: "Last name", kind: "text", autoComplete: "off" },
    { name: "email", label: "Email", kind: "email", autoComplete: "off" },
    phone,
    { name: "title", label: "Job title", kind: "text" },
    { name: "accountId", label: "Company", kind: "record", recordType: "account" },
    { name: "lifecycleStage", label: "Lifecycle stage", kind: "choice", choices: LIFECYCLE_STAGES },
    { name: "timezone", label: "Timezone", kind: "choice", choices: TIMEZONES },
  ],
  account: [
    { name: "name", label: "Name", kind: "text", required: true, autoComplete: "off" },
    { name: "domain", label: "Domain", kind: "text" },
    { name: "website", label: "Website", kind: "url" },
    { name: "industry", label: "Industry", kind: "text" },
    { name: "city", label: "City", kind: "text" },
    { name: "country", label: "Country", kind: "text" },
    phone,
  ],
  lead: [
    { name: "firstName", label: "First name", kind: "text", autoComplete: "off" },
    { name: "lastName", label: "Last name", kind: "text", autoComplete: "off" },
    { name: "companyName", label: "Company", kind: "text" },
    { name: "title", label: "Job title", kind: "text" },
    { name: "email", label: "Email", kind: "email", autoComplete: "off" },
    phone,
    { name: "source", label: "Source", kind: "text" },
    { name: "status", label: "Status", kind: "choice", choices: LEAD_STATUSES },
  ],
  deal: [
    { name: "name", label: "Deal name", kind: "text", required: true, autoComplete: "off" },
    { name: "accountId", label: "Company", kind: "record", recordType: "account" },
    { name: "contactId", label: "Contact", kind: "record", recordType: "contact" },
    { name: "stageId", label: "Stage", kind: "setting", list: "deal", filter: "stage" },
    { name: "amountMinor", label: "Amount", kind: "money" },
    { name: "currency", label: "Currency", kind: "currency" },
    { name: "expectedCloseDate", label: "Expected close", kind: "date" },
  ],
  case: [
    { name: "subject", label: "Subject", kind: "text", required: true, autoComplete: "off" },
    { name: "contactId", label: "Contact", kind: "record", recordType: "contact" },
    { name: "accountId", label: "Company", kind: "record", recordType: "account" },
    { name: "priorityId", label: "Priority", kind: "setting", list: "case", filter: "priority" },
    {
      name: "statusId",
      label: "Status",
      kind: "setting",
      list: "case",
      filter: "status",
      editOnly: true,
    },
    { name: "description", label: "Description", kind: "textarea" },
  ],
};

export const CREATE_SCHEMAS: Record<ListType, z.ZodType> = {
  contact: contactCreate,
  account: accountCreate,
  lead: leadCreate,
  deal: dealCreate,
  case: caseCreate,
};

/** Form field names for custom fields: "cf__budget_band" (a dot would nest in React Hook Form). */
export const CF_PREFIX = "cf__";

/** The type's fields for a create or edit form, its custom fields last. */
export function fieldsFor(
  type: ListType,
  mode: "create" | "update",
  defs: readonly FieldDefinitionInfo[] = [],
): FieldSpec[] {
  return [
    ...FORM_FIELDS[type].filter((field) => mode === "update" || !field.editOnly),
    ...defs.map((def) => ({
      name: `${CF_PREFIX}${def.key}`,
      label: def.label,
      kind: "custom" as const,
      def,
    })),
  ];
}

/** Problems with the custom values in a form, by form field name. */
export function customFieldErrors(
  defs: readonly FieldDefinitionInfo[],
  values: FormValues,
): Record<string, string> {
  const input = Object.fromEntries(
    defs.map((def) => [def.key, values[`${CF_PREFIX}${def.key}`] ?? ""]),
  );
  const { issues } = cleanCustomFields(defs, input, {}, true);
  return Object.fromEntries(issues.map((i) => [`${CF_PREFIX}${i.key}`, i.message]));
}

export function choiceLabel(value: string): string {
  return labelOf(value);
}

/** "250,000.50" -> 25000050 minor units; NaN when it isn't an amount. Blank is null. */
export function toMinor(value: string): number | null {
  const cleaned = value.replaceAll(",", "").trim();
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 100);
}

/**
 * Form values -> service input. Blank text goes as "" (the schema turns it into null), a blank
 * link or date clears it, and a blank choice is left out so the service's default applies.
 */
export function toPayload(
  type: ListType,
  values: FormValues,
  only?: ReadonlySet<string>,
  defs: readonly FieldDefinitionInfo[] = [],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  // Custom values go together under customFields; a blank one clears the value.
  const custom: Record<string, unknown> = {};
  for (const def of defs) {
    const name = `${CF_PREFIX}${def.key}`;
    if (only && !only.has(name)) continue;
    const value = values[name] ?? "";
    custom[def.key] = value === "" ? null : value;
  }
  if (Object.keys(custom).length) payload.customFields = custom;
  for (const field of FORM_FIELDS[type]) {
    if (only && !only.has(field.name)) continue;
    const value = values[field.name] ?? "";
    switch (field.kind) {
      case "record":
      case "date":
        payload[field.name] = value === "" ? null : value;
        break;
      case "money":
        payload[field.name] = toMinor(value);
        break;
      case "choice":
      case "setting":
      case "currency":
        if (value !== "") payload[field.name] = value;
        break;
      default:
        payload[field.name] = value;
    }
  }
  return payload;
}

/** A clash's field ("phone", "customFields.budget") as the form names it ("phone", "cf__budget"). */
export function clashFieldName(field: string): string {
  return field.startsWith("customFields.")
    ? `${CF_PREFIX}${field.slice("customFields.".length)}`
    : field;
}

/**
 * The values someone else saved, as form values by form field name (task 5.4). `theirs` is the
 * stored value, read the same way as the record that fills the edit form.
 */
export function clashFormValues(
  type: ListType,
  clashes: readonly { field: string; theirs: unknown }[],
): FormValues {
  const values: FormValues = {};
  for (const { field, theirs } of clashes) {
    const name = clashFieldName(field);
    const record = name.startsWith(CF_PREFIX)
      ? { customFields: { [name.slice(CF_PREFIX.length)]: theirs } }
      : { [name === "phone" ? "phoneRaw" : name]: theirs };
    values[name] = formDefaults(type, record)[name] ?? "";
  }
  return values;
}

/** A record's current values as form values, for the edit form. */
export function formDefaults(type: ListType, record: Record<string, unknown>): FormValues {
  const values: FormValues = {};
  const custom = record.customFields;
  if (custom && typeof custom === "object") {
    for (const [key, value] of Object.entries(custom)) {
      values[`${CF_PREFIX}${key}`] =
        typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : "";
    }
  }
  for (const field of FORM_FIELDS[type]) {
    const value = field.name === "phone" ? record.phoneRaw : record[field.name];
    if (field.kind === "money") {
      values[field.name] = typeof value === "number" ? String(value / 100) : "";
    } else {
      values[field.name] = typeof value === "string" ? value : "";
    }
  }
  return values;
}
