import { newId, type Transaction } from "@leadline/db";
import { sql, type SQL } from "drizzle-orm";
import type { AuthAdmin } from "./auth-admin.ts";

/**
 * AuthAdmin for tests: creates accounts in auth.users inside the test's transaction. The real one
 * is a call to Supabase's auth server, so the fake steps out of any `authenticated` role it's
 * called under (withUser) while it works, like that separate server would.
 */
export class FakeAuthAdmin implements AuthAdmin {
  readonly deleted: string[] = [];
  readonly invited: { email: string; redirectTo: string }[] = [];

  private readonly db: Transaction;

  constructor(db: Transaction) {
    this.db = db;
  }

  async createUser(input: { email: string; password: string; fullName: string }) {
    return this.insert(input.email, input.fullName);
  }

  async inviteUser(input: { email: string; redirectTo: string }) {
    this.invited.push(input);
    return this.insert(input.email, "");
  }

  async findUserByEmail(email: string) {
    const rows = await this.asAuthServer<{ id: string }>(
      sql`select id from auth.users where lower(email) = lower(${email})`,
    );
    return rows[0] ?? null;
  }

  async deleteUser(id: string) {
    this.deleted.push(id);
    await this.asAuthServer(sql`delete from auth.users where id = ${id}`);
  }

  private async insert(email: string, fullName: string) {
    const id = newId();
    const metadata = JSON.stringify({ full_name: fullName });
    await this.asAuthServer(
      sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${metadata}::jsonb)`,
    );
    return { id };
  }

  private async asAuthServer<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
    const [current] = await this.db.execute<{ role: string }>(sql`select current_user as role`);
    const role = current?.role ?? "postgres";
    if (role !== "postgres") await this.db.execute(sql`reset role`);
    try {
      return [...(await this.db.execute(query))] as T[];
    } finally {
      if (role !== "postgres") await this.db.execute(sql.raw(`set local role ${role}`));
    }
  }
}
