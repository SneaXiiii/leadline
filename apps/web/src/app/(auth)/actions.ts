"use server";

import { signInInput } from "@leadline/core/schemas";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/safe-redirect.ts";
import { createSupabaseServerClient } from "@/lib/supabase/server.ts";

export interface SignInResult {
  error: string;
}

/** Signs in with email and password, then goes to `next`. Returns an error message on failure. */
export async function signIn(values: unknown, next?: string): Promise<SignInResult> {
  const parsed = signInInput.safeParse(values);
  if (!parsed.success) return { error: "Enter your email address and password." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "That email and password don't match an account." };
  redirect(safeNextPath(next));
}

/** Signs out of this browser only; the same person may be signed in elsewhere. */
export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/sign-in");
}
