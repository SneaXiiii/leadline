import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/server";

/** Sign-in providers the app offers. `azure` is Supabase's name for Microsoft. */
export const OAUTH_PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "azure", label: "Microsoft" },
] as const;

export type OAuthProviderId = (typeof OAUTH_PROVIDERS)[number]["id"];

export function isOAuthProviderId(value: unknown): value is OAuthProviderId {
  return OAUTH_PROVIDERS.some((provider) => provider.id === value);
}

/** Which providers are switched on in this Supabase project. */
export async function enabledOAuthProviders(): Promise<OAuthProviderId[]> {
  try {
    const res = await fetch(`${supabaseUrl()}/auth/v1/settings`, {
      headers: { apikey: supabasePublishableKey() },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    return OAUTH_PROVIDERS.map((provider) => provider.id).filter((id) => settings.external?.[id]);
  } catch {
    return [];
  }
}
