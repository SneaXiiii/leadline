import { isNull, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

/**
 * The condition every read and edit of records adds: archived (soft-deleted) rows are hidden.
 * Row-level security handles which workspace; this handles archived. Use it everywhere.
 */
export function notArchived(table: { archivedAt: PgColumn }): SQL {
  return isNull(table.archivedAt);
}
