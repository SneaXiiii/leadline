import type { ListType } from "@leadline/core/schemas";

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
const label = (key: string) => (row: ListRow) => {
  const value = text(key)(row);
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "";
};
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const date = (key: string) => (row: ListRow) => {
  const value = row[key];
  if (value === null || value === undefined || value === "") return "";
  const parsed = value instanceof Date ? value : new Date(asText(value));
  return Number.isNaN(parsed.getTime()) ? "" : dateFormat.format(parsed);
};
const money = (row: ListRow) => {
  const minor = row.amountMinor;
  if (typeof minor !== "number") return "";
  const currency = typeof row.currency === "string" ? row.currency : "PKR";
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
};
const phoneFlag = (row: ListRow) => (row.phoneInvalid === true ? "needs checking" : null);

export const LIST_DEFINITIONS: Record<ListType, ListDefinition> = {
  contact: {
    type: "contact",
    defaultSort: { field: "name", dir: "asc" },
    title: "Contacts",
    noun: ["contact", "contacts"],
    columns: [
      { id: "name", header: "Name", sort: "name", render: text("name") },
      { id: "email", header: "Email", sort: "email", render: text("email") },
      { id: "phone", header: "Phone", render: text("phone"), flag: phoneFlag },
      { id: "title", header: "Title", render: text("title") },
      { id: "company", header: "Company", sort: "company", render: text("company") },
      { id: "stage", header: "Stage", sort: "stage", render: label("stage") },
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
      { id: "name", header: "Name", sort: "name", render: text("name") },
      { id: "domain", header: "Domain", render: text("domain") },
      { id: "industry", header: "Industry", sort: "industry", render: text("industry") },
      { id: "city", header: "City", sort: "city", render: text("city") },
      { id: "country", header: "Country", render: text("country") },
      { id: "phone", header: "Phone", render: text("phone") },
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
      { id: "name", header: "Name", sort: "name", render: text("name") },
      { id: "company", header: "Company", sort: "company", render: text("company") },
      { id: "email", header: "Email", render: text("email") },
      { id: "phone", header: "Phone", render: text("phone") },
      { id: "source", header: "Source", render: text("source") },
      { id: "status", header: "Status", sort: "status", render: label("status") },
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
      { id: "name", header: "Deal", sort: "name", render: text("name") },
      { id: "company", header: "Company", render: text("company") },
      { id: "contact", header: "Contact", render: text("contact") },
      { id: "stage", header: "Stage", sort: "stage", render: text("stage") },
      { id: "amount", header: "Amount", sort: "amount", render: money },
      { id: "close", header: "Expected close", sort: "close", render: date("close") },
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
      { id: "subject", header: "Subject", sort: "subject", render: text("subject") },
      { id: "contact", header: "Contact", render: text("contact") },
      { id: "company", header: "Company", render: text("company") },
      { id: "status", header: "Status", sort: "status", render: text("status") },
      { id: "priority", header: "Priority", sort: "priority", render: text("priority") },
      { id: "created", header: "Opened", sort: "created", render: date("created") },
    ],
    defaultColumns: ["subject", "contact", "status", "priority", "created"],
  },
};
