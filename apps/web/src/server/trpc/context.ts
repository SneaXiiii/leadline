import "server-only";
import { getDb } from "@/lib/db.ts";
import { getUserId } from "@/lib/session.ts";

/** Per-request context: the database, the signed-in user (if any), and the site's origin. */
export async function createContext(req: Request) {
  return { db: getDb(), userId: await getUserId(), origin: new URL(req.url).origin };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
