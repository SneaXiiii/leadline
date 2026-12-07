import "server-only";
import type { Db } from "@leadline/db";
import { getDb } from "@/lib/db.ts";
import { siteOrigin } from "@/lib/same-origin.ts";
import { getUserId } from "@/lib/session.ts";

/** Per-request context: the database, the signed-in user (if any), and the site's origin. */
export interface Context {
  /** The shared client in the app; a rolled-back transaction in tests. */
  db: Db;
  userId: string | null;
  origin: string;
}

export async function createContext(req: Request): Promise<Context> {
  return { db: getDb(), userId: await getUserId(), origin: siteOrigin(req) };
}
