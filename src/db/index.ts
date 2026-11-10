import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export { schema };

/** The database name of every table in the schema, sorted. */
export function tableNames(): string[] {
  return (Object.values(schema) as unknown[])
    .filter((value) => is(value, PgTable))
    .map((table) => getTableName(table as PgTable))
    .sort();
}

/** Opens a Drizzle client. Call `close()` when done (scripts, tests). */
export function connect(databaseUrl: string, options: { max?: number } = {}) {
  const client = postgres(databaseUrl, { max: options.max ?? 10, onnotice: () => {} });
  const db = drizzle(client, { schema });
  return { db, close: () => client.end({ timeout: 5 }) };
}

export type Database = ReturnType<typeof connect>["db"];
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** What feature code should accept: the shared client or an open transaction. */
export type Db = Database | Transaction;

// Next.js reloads modules in dev, so the app's client is kept on globalThis to avoid leaking connections.
const globalForDb = globalThis as { leadlineDb?: Database };

/** The app's shared client, from DATABASE_URL. */
export function getDb(): Database {
  if (!globalForDb.leadlineDb) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL is not set");
    globalForDb.leadlineDb = connect(databaseUrl).db;
  }
  return globalForDb.leadlineDb;
}
