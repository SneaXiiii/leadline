"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { devSignIn } from "@/lib/auth/dev-login";
import { isOAuthProviderId } from "@/lib/auth/providers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function signInWithProvider(formData: FormData) {
  const provider = formData.get("provider");
  if (!isOAuthProviderId(provider)) redirect("/login?error=provider");

  const origin = (await headers()).get("origin");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${origin}/auth/callback`,
      // Microsoft only returns the email address when asked for it.
      scopes: provider === "azure" ? "email" : undefined,
    },
  });
  if (error || !data.url) redirect("/login?error=provider");
  redirect(data.url);
}

export async function signInAsDevUser(formData: FormData) {
  await devSignIn(String(formData.get("userId")));
  redirect("/");
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  // Only this browser: the same person may be signed in on their phone too.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
