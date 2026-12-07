import type { Db } from "@leadline/db";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { fieldDefinitionsFor } from "../custom-fields/definitions.ts";
import { ValidationError } from "../errors.ts";
import { CUSTOM_PREFIX, listRecords, type ListRow } from "../lists/list.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor } from "../records/shared.ts";
import { exportQuery, type ListType } from "../schemas/lists.ts";
import type { Member } from "../workspaces/membership.ts";

// Export a list view to .csv or .xlsx (task 4.9): the rows the list shows (search, filters and
// sort included), with the chosen columns. Headers use the names the importer recognises, so an
// export imports back without changing anything.

/** A list column as spreadsheet columns: most are one, a person's name is first and last. */
interface ExportColumn {
  headers: string[];
  values: (row: ListRow) => unknown[];
}

const text = (key: string) => (row: ListRow) => [row[key]];
const one = (header: string, key: string = header.toLowerCase()): ExportColumn => ({
  headers: [header],
  values: text(key),
});
const personName: ExportColumn = {
  headers: ["First name", "Last name"],
  values: (row) => [row.firstName, row.lastName],
};
const day = (header: string, key: string): ExportColumn => ({
  headers: [header],
  values: (row) => [row[key] instanceof Date ? row[key].toISOString().slice(0, 10) : row[key]],
});

const COLUMNS: Record<ListType, Record<string, ExportColumn>> = {
  contact: {
    name: personName,
    email: one("Email"),
    phone: one("Phone"),
    title: one("Job title", "title"),
    company: one("Company"),
    stage: one("Stage"),
    owner: one("Owner"),
    created: day("Added", "created"),
    updated: day("Updated", "updated"),
  },
  account: {
    name: one("Name"),
    domain: one("Domain"),
    industry: one("Industry"),
    city: one("City"),
    country: one("Country"),
    phone: one("Phone"),
    owner: one("Owner"),
    created: day("Added", "created"),
  },
  lead: {
    name: personName,
    company: one("Company"),
    email: one("Email"),
    phone: one("Phone"),
    source: one("Source"),
    status: one("Status"),
    owner: one("Owner"),
    created: day("Added", "created"),
  },
  deal: {
    name: one("Deal", "name"),
    company: one("Company"),
    contact: one("Contact"),
    stage: one("Stage"),
    amount: {
      headers: ["Amount", "Currency"],
      values: (row) => [
        typeof row.amountMinor === "number" ? row.amountMinor / 100 : null,
        row.currency,
      ],
    },
    close: day("Expected close", "close"),
    owner: one("Owner"),
    created: day("Added", "created"),
  },
  case: {
    subject: one("Subject"),
    contact: one("Contact"),
    company: one("Company"),
    status: one("Status"),
    priority: one("Priority"),
    owner: one("Owner"),
    created: day("Opened", "created"),
  },
};

/** The most rows one export writes. */
const MAX_ROWS = 100_000;
const PAGE = 200;

/** A cell as text: blank for nothing, ISO for dates, yes/no for true/false. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

/**
 * Spreadsheet formula injection: a CSV cell that starts with = + - @ (or a tab or carriage
 * return) is read as a formula by Excel and Sheets. A leading apostrophe makes it text; the
 * importer takes the apostrophe off again.
 */
export function neutralizeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export interface ExportFile {
  fileName: string;
  contentType: string;
  bytes: Uint8Array<ArrayBuffer>;
  rows: number;
}

/** The list view's rows as a .csv or .xlsx file with the chosen columns. */
export async function exportList(db: Db, actor: Member, input: unknown): Promise<ExportFile> {
  assertCan(actor, "records.export");
  const { format, columns, ...view } = exportQuery.parse(input);
  const custom = await asActor(db, actor, (tx) =>
    fieldDefinitionsFor(tx, actor.workspaceId, view.type),
  );
  const chosen = columns.map((id): ExportColumn => {
    if (id.startsWith(CUSTOM_PREFIX)) {
      const key = id.slice(CUSTOM_PREFIX.length);
      const def = custom.find((d) => d.key === key);
      if (!def) throw new ValidationError(`There's no column "${id}" to export.`);
      return {
        headers: [def.label],
        values: (row) => [(row.customFields as Record<string, unknown> | null)?.[key]],
      };
    }
    const column = COLUMNS[view.type][id];
    if (!column) throw new ValidationError(`There's no column "${id}" to export.`);
    return column;
  });
  const headers = chosen.flatMap((c) => c.headers);

  const rows: string[][] = [];
  let cursor: string | undefined;
  do {
    const page = await listRecords(db, actor, {
      ...view,
      limit: PAGE,
      ...(cursor ? { cursor } : {}),
    });
    for (const row of page.rows) rows.push(chosen.flatMap((c) => c.values(row).map(cellText)));
    cursor = page.nextCursor ?? undefined;
  } while (cursor && rows.length < MAX_ROWS);

  const stamp = new Date().toISOString().slice(0, 10);
  const name = `${view.type}s-${stamp}`;
  return format === "csv"
    ? {
        fileName: `${name}.csv`,
        contentType: "text/csv; charset=utf-8",
        bytes: csvBytes(headers, rows),
        rows: rows.length,
      }
    : {
        fileName: `${name}.xlsx`,
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        bytes: await xlsxBytes(headers, rows),
        rows: rows.length,
      };
}

/** UTF-8 byte order mark. */
const BOM = String.fromCharCode(0xfeff);

function csvBytes(headers: string[], rows: string[][]): Uint8Array<ArrayBuffer> {
  const csv = Papa.unparse(
    { fields: headers.map(neutralizeCell), data: rows.map((r) => r.map(neutralizeCell)) },
    { newline: "\r\n" },
  );
  // A BOM, so Excel opens it as UTF-8 (names with accents, Urdu).
  return new TextEncoder().encode(`${BOM}${csv}`);
}

/** Every cell is written as text, never as a formula, whatever it starts with. */
async function xlsxBytes(headers: string[], rows: string[][]): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Export");
  sheet.addRow(headers).font = { bold: true };
  for (const row of rows) sheet.addRow(row);
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
