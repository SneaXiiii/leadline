import { newId, type Transaction } from "@leadline/db";
import { sql } from "drizzle-orm";
import type { AuthAdmin } from "./auth-admin.ts";

/** AuthAdmin for tests: creates accounts in auth.users inside the test's transaction. */
export class FakeAuthAdmin implements AuthAdmin {
  readonly deleted: string[] = [];
  readonly invited: { email: string; redirectTo: string }[] = [];

  constructor(private readonly db: Transaction) {}

  async createUser(input: { email: string; password: string; fullName: string }) {
    return this.insert(input.email, input.fullName);
  }

  async inviteUser(input: { email: string; redirectTo: string }) {
    this.invited.push(input);
    return this.insert(input.email, "");
  }

  async findUserByEmail(email: string) {
    const rows = await this.db.execute<{ id: string }>(
      sql`select id from auth.users where lower(email) = lower(${email})`,
    );
    return rows[0] ?? null;
  }

  async deleteUser(id: string) {
    this.deleted.push(id);
    await this.db.execute(sql`delete from auth.users where id = ${id}`);
  }

  private async insert(email: string, fullName: string) {
    const id = newId();
    const metadata = JSON.stringify({ full_name: fullName });
    await this.db.execute(
      sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${metadata}::jsonb)`,
    );
    return { id };
  }
}
