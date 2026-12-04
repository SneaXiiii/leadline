import "server-only";
import { connect, type Database } from "@leadline/db";
import { env } from "./env.ts";

// Dev reloads modules; keep one client per process so connections don't leak.
const globalForDb = globalThis as { leadlineDb?: Database };

/** The app's database client, connected as the table owner. Scope user work with withUser(). */
export function getDb(): Database {
  globalForDb.leadlineDb ??= connect(env().DATABASE_URL).db;
  return globalForDb.leadlineDb;
}
