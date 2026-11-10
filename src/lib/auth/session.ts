import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { findAppUser, type AppUser } from "./users";

/**
 * The signed-in user, or null. Reads the session cookie, so call it inside a <Suspense>
 * boundary. The result is shared by everything rendering in the same request.
 */
export const getCurrentUser = cache(async (): Promise<AppUser | null> => {
  // The session check compares the token's expiry with the clock, so it must run per request.
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) return null;
  return findAppUser(getDb(), userId);
});

/** The signed-in user. Sends the visitor to the login page when there is none. */
export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
