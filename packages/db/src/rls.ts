import { sql } from "drizzle-orm";
import type { Db, Transaction } from "./client.ts";

/**
 * Runs `work` in a transaction as the signed-in user: role `authenticated` with the user's id in
 * request.jwt.claims, exactly as Supabase's data API does, so auth.uid() and every row-level
 * security policy apply. All queries a person triggers should go through this.
 */
export async function withUser<T>(
  db: Db,
  userId: string,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = JSON.stringify({ sub: userId, role: "authenticated" });
    await tx.execute(sql`select set_config('request.jwt.claims', ${claims}, true)`);
    await tx.execute(sql`set local role authenticated`);
    const result = await work(tx);
    // When nested in an outer transaction (tests), SET LOCAL would outlive this savepoint.
    await tx.execute(sql`reset role`);
    await tx.execute(sql`select set_config('request.jwt.claims', '', true)`);
    return result;
  });
}
