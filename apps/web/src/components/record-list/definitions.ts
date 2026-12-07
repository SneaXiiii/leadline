import type { FieldDefinitionInfo, ListType } from "@leadline/core/schemas";
import { formatDate, formatMoney, labelOf } from "@/lib/format.ts";

/** A row as the list API returns it. */
export type ListRow = Record<string, unknown> & { id: string };

export interface ColumnDef {
  id: string;
  header: string;
  /** The server sort field, if the column can be sorted. */
  sort?: string;
  render: (row: ListRow) => string;
  /** Extra marker shown after the value, e.g. a phone that needs checking. */
  flag?: (row: ListRow) => string | null;
  /** The column that links to the record's detail page. */
  link?: true;
}

export interface ListDefinition {
  type: ListType;
  /** Plural, for the page title: "Contacts". */
  title: string;
  /** For counts: "contact" / "contacts". */
  noun: [string, string];
  columns: ColumnDef[];
  defaultColumns: string[];
  /** The server's default sort for this list (packages/core/src/lists/config.ts). */
  defaultSort: { field: string; dir: "asc" | "desc" };
}

/** A cell value as text: strings and numbers as they are, dates as ISO, anything else blank. */
function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  return "";
}
const text = (key: string) => (row: ListRow) => asText(row[key]);
const label = (key: string) => (row: ListRow) => labelOf(text(key)(row));
const date = (key: string) => (row: ListRow) => formatDate(row[key]);
const money = (row: ListRow) =>
  formatMoney(
    typeof row.amountMinor === "number" ? row.amountMinor : null,
    typeof row.currency === "string" ? row.currency : undefined,
  );
const phoneFlag = (row: ListRow) => (row.phoneInvalid === true ? "needs checking" : null);

export const LIST_DEFINITIONS: Record<ListType, ListDefinition> = {
  contact: {
    type: "contact",
    defaultSort: { field: "name", dir: "asc" },
    title: "Contacts",
    noun: ["contact", "contacts"],
    columns: [
      { id: "name", header: "Name", sort: "name", render: text("name"), link: true },
      { id: "email", header: "Email", sort: "email", render: text("email") },
      { id: "phone", header: "Phone", render: text("phone"), flag: phoneFlag },
      { id: "title", header: "Title", render: text("title") },
      { id: "company", header: "Company", sort: "company", render: text("company") },
      { id: "stage", header: "Stage", sort: "stage", render: label("stage") },
      { id: "owner", header: "Owner", render: text("owner") },
      { id: "created", header: "Added", sort: "created", render: date("created") },
      { id: "updated", header: "Updated", sort: "updated", render: date("updated") },
    ],
    defaultColumns: ["name", "email", "phone", "company", "stage"],
  },
  account: {
    type: "account",
    defaultSort: { field: "name", dir: "asc" },
    title: "Companies",
    noun: ["company", "companies"],
    columns: [
      { id: "name", header: "Name", sort: "name", render: text("name"), link: true },
      { id: "domain", header: "Domain", render: text("domain") },
      { id: "industry", header: "Industry", sort: "industry", render: text("industry") },
      { id: "city", header: "City", sort: "city", render: text("city") },
      { id: "country", header: "Country", render: text("country") },
      { id: "phone", header: "Phone", render: text("phone") },
      { id: "owner", header: "Owner", render: text("owner") },
      { id: "created", header: "Added", sort: "created", render: date("created") },
    ],
    defaultColumns: ["name", "industry", "city", "phone"],
  },
  lead: {
    type: "lead",
    defaultSort: { field: "created", dir: "desc" },
    title: "Leads",
    noun: ["lead", "leads"],
    columns: [
      { id: "name", header: "Name", sort: "name", render: text("name"), link: true },
      { id: "company", header: "Company", sort: "company", render: text("company") },
      { id: "email", header: "Email", render: text("email") },
      { id: "phone", header: "Phone", render: text("phone") },
      { id: "source", header: "Source", render: text("source") },
      { id: "status", header: "Status", sort: "status", render: label("status") },
      { id: "owner", header: "Owner", render: text("owner") },
      { id: "created", header: "Added", sort: "created", render: date("created") },
    ],
    defaultColumns: ["name", "company", "email", "status", "created"],
  },
  deal: {
    type: "deal",
    defaultSort: { field: "created", dir: "desc" },
    title: "Deals",
    noun: ["deal", "deals"],
    columns: [
      { id: "name", header: "Deal", sort: "name", render: text("name"), link: true },
      { id: "company", header: "Company", render: text("company") },
      { id: "contact", header: "Contact", render: text("contact") },
      { id: "stage", header: "Stage", sort: "stage", render: text("stage") },
      { id: "amount", header: "Amount", sort: "amount", render: money },
      { id: "close", header: "Expected close", sort: "close", render: date("close") },
      { id: "owner", header: "Owner", render: text("owner") },
      { id: "created", header: "Added", sort: "created", render: date("created") },
    ],
    defaultColumns: ["name", "company", "stage", "amount", "close"],
  },
  case: {
    type: "case",
    defaultSort: { field: "created", dir: "desc" },
    title: "Cases",
    noun: ["case", "cases"],
    columns: [
      { id: "subject", header: "Subject", sort: "subject", render: text("subject"), link: true },
      { id: "contact", header: "Contact", render: text("contact") },
      { id: "company", header: "Company", render: text("company") },
      { id: "status", header: "Status", sort: "status", render: text("status") },
      { id: "priority", header: "Priority", sort: "priority", render: text("priority") },
      { id: "owner", header: "Owner", render: text("owner") },
      { id: "created", header: "Opened", sort: "created", render: date("created") },
    ],
    defaultColumns: ["subject", "contact", "status", "priority", "created"],
  },
};

/** A custom value as text: yes/no, dates formatted, numbers and text as they are. */
export function formatCustomValue(def: FieldDefinitionInfo, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (def.type === "boolean") return value === true ? "Yes" : value === false ? "No" : "";
  if (def.type === "date") return formatDate(value);
  if (def.type === "number" && typeof value === "number") return value.toLocaleString("en-US");
  return asText(value);
}

/** The list's columns plus one per custom field (`cf.<key>`), hidden until chosen. */
export function withCustomColumns(
  definition: ListDefinition,
  defs: readonly FieldDefinitionInfo[],
): ListDefinition {
  if (defs.length === 0) return definition;
  return {
    ...definition,
    columns: [
      ...definition.columns,
      ...defs.map((def) => ({
        id: `cf.${def.key}`,
        header: def.label,
        render: (row: ListRow) => {
          const custom = row.customFields;
          return custom && typeof custom === "object"
            ? formatCustomValue(def, (custom as Record<string, unknown>)[def.key])
            : "";
        },
      })),
    ],
  };
}
