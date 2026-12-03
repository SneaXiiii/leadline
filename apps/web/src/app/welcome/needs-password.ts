import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server.ts";

/**
 * True for people who arrived from an invitation email and haven't chosen a password yet.
 * Supabase marks invited accounts with invited_at; accepting records password_set.
 */
export async function needsPassword(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user?.invited_at) return false;
  const metadata = user.user_metadata as { password_set?: boolean };
  return metadata.password_set !== true;
}
