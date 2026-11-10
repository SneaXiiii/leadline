import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { devToolsEnabled } from "@/lib/env";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Signs the visitor in as any user in the users table, with no password. Dev and staging only.
 *
 * Seed data only fills our own tables, so the matching Supabase Auth account is created here
 * on first use, with the same id as the users row.
 */
export async function devSignIn(userId: string): Promise<void> {
  if (!devToolsEnabled()) throw new Error("Dev login is switched off in production");

  const [user] = await getDb().select().from(schema.users).where(eq(schema.users.id, userId));
  if (!user) throw new Error("No such user");

  const admin = createSupabaseAdminClient();
  const existing = await admin.auth.admin.getUserById(user.id);
  if (!existing.data.user) {
    // An account with this email but another id is left over from an earlier seed: replace it.
    const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const stale = list?.users.find((account) => account.email === user.email);
    if (stale) await admin.auth.admin.deleteUser(stale.id);
    const created = await admin.auth.admin.createUser({
      id: user.id,
      email: user.email,
      email_confirm: true,
      user_metadata: { name: user.name },
    });
    // Losing a race with another sign-in as the same user is fine: the account exists now.
    if (created.error && !(await admin.auth.admin.getUserById(user.id)).data.user) {
      throw new Error(`Could not create the auth account: ${created.error.message}`);
    }
  }

  // A one-time sign-in link, used straight away instead of being emailed. Each new link for a
  // user cancels the previous one, so two sign-ins as the same user at once can trip over each
  // other; trying again settles it.
  const supabase = await createSupabaseServerClient();
  let failure = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
    if (link.error) {
      failure = link.error.message;
      continue;
    }
    const { error } = await supabase.auth.verifyOtp({
      type: "magiclink",
      token_hash: link.data.properties.hashed_token,
    });
    if (!error) return;
    failure = error.message;
  }
  throw new Error(`Could not start the session: ${failure}`);
}
