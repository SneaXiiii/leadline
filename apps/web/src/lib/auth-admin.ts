import "server-only";
import { ConflictError, type AuthAdmin } from "@leadline/core";
import { schema } from "@leadline/db";
import { sql } from "drizzle-orm";
import { getDb } from "./db.ts";
import { createSupabaseAdminClient } from "./supabase/server.ts";

/** AuthAdmin backed by the Supabase admin API (secret key; server only). */
export function supabaseAuthAdmin(): AuthAdmin {
  const admin = createSupabaseAdminClient().auth.admin;
  return {
    async createUser({ email, password, fullName }) {
      const { data, error } = await admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (error?.code === "email_exists") {
        throw new ConflictError("An account with that email already exists.");
      }
      if (error) throw error;
      return { id: data.user.id };
    },
    async inviteUser({ email, redirectTo }) {
      const { data, error } = await admin.inviteUserByEmail(email, { redirectTo });
      if (error) throw error;
      return { id: data.user.id };
    },
    async findUserByEmail(email) {
      // public.users mirrors every auth account (sync trigger), and is indexed on lower(email).
      const [row] = await getDb()
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(sql`lower(${schema.users.email}) = lower(${email})`);
      return row ?? null;
    },
    async deleteUser(id) {
      const { error } = await admin.deleteUser(id);
      if (error) throw error;
    },
  };
}
