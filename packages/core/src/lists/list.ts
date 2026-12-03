import { type Db } from "@leadline/db";
import { and, asc, desc, sql, type SQL } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor } from "../records/shared.ts";
import { listOptionsInput, listQuery } from "../schemas/lists.ts";
import type { Member } from "../workspaces/membership.ts";
import { LISTS, type ListRow } from "./config.ts";

export type { ListRow } from "./config.ts";

export interface ListPage {
  rows: ListRow[];
  /** Pass back to get the next page; null on the last page. */
  nextCursor: string | null;
  /** How many records match, on the first page only (null on later pages). */
  total: number | null;
}

function encodeCursor(value: string, id: string): string {
  return Buffer.from(JSON.stringify([value, id])).toString("base64url");
}

function decodeCursor(cursor: string): [string, string] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string" &&
      /^[0-9a-f-]{36}$/i.test(parsed[1])
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // Falls through to the validation error below.
  }
  throw new ValidationError("That page link is no longer valid. Reload the list.");
}

/** "0300 123" -> "300123", to match the E.164 form; null unless the search has 4+ digits. */
function phoneDigits(q: string): string | null {
  const digits = q.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.startsWith("0") ? digits.slice(1) : digits;
}

/** A contains-pattern for ILIKE, with the user's % _ and \ taken literally. */
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/**
 * One page of a list view. Search, filters and sort run in the database; paging is keyset
 * (cursor) based on the sort value plus id, so pages stay stable and fast at any depth.
 */
export async function listRecords(db: Db, actor: Member, input: unknown): Promise<ListPage> {
  assertCan(actor, "records.read");
  const query = listQuery.parse(input);
  const config = LISTS[query.type];
  const requested = query.sort && config.sorts[query.sort.field] ? query.sort : undefined;
  const { field, dir } = requested ?? config.defaultSort;
  const sort = config.sorts[field];
  if (!sort) throw new Error(`list ${query.type} has no sort ${field}`);
  const limit = query.limit ?? 100;

  const conditions: (SQL | undefined)[] = [
    sql`${config.workspaceColumn} = ${actor.workspaceId}`,
    sql`${config.archivedColumn} is null`,
  ];
  if (query.q) conditions.push(config.search(likePattern(query.q), phoneDigits(query.q)));
  for (const [key, values] of Object.entries(query.filters ?? {})) {
    const filter = config.filters[key];
    if (!filter) {
      throw new ValidationError("Some fields need fixing.", [
        { path: `filters.${key}`, message: "Unknown filter." },
      ]);
    }
    conditions.push(filter.where(values));
  }
  const matching = and(...conditions);

  let where = matching;
  if (query.cursor) {
    const [value, id] = decodeCursor(query.cursor);
    const after = dir === "asc" ? sql`>` : sql`<`;
    where = and(
      matching,
      sql`(${sort.expr}, ${config.idColumn}) ${after} (${value}::${sql.raw(sort.type)}, ${id}::uuid)`,
    );
  }
  const order = dir === "asc" ? asc : desc;

  return asActor(db, actor, async (tx) => {
    const rows = await config.run(tx, {
      where,
      orderBy: [order(sort.expr), order(config.idColumn)],
      limit: limit + 1,
      sortKey: sort.expr,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      rows: page.map(({ _sort: _, ...row }) => row),
      nextCursor: rows.length > limit && last ? encodeCursor(String(last._sort), last.id) : null,
      total: query.cursor ? null : await config.count(tx, matching),
    };
  });
}

export interface ListFilterOptions {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

/** The filters a list offers, with their choices for this workspace. */
export async function listFilterOptions(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<{ filters: ListFilterOptions[]; sorts: string[] }> {
  assertCan(actor, "records.read");
  const { type } = listOptionsInput.parse(input);
  const config = LISTS[type];
  return asActor(db, actor, async (tx) => ({
    filters: await Promise.all(
      Object.entries(config.filters).map(async ([key, filter]) => ({
        key,
        label: filter.label,
        options: filter.choices
          ? [...filter.choices]
          : ((await filter.options?.(tx, actor.workspaceId)) ?? []),
      })),
    ),
    sorts: Object.keys(config.sorts),
  }));
}
