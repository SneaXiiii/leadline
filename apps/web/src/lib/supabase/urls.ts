// Where the browser reaches Supabase, and which cookie holds the session (task 6.2).

/**
 * The browser talks to Supabase through the app: next.config.ts forwards /supabase/* (websockets
 * included) to the local stack. A phone on the Wi-Fi or a visitor through a tunnel then needs
 * nothing but the app's own address.
 */
export function browserSupabaseUrl(origin: string): string {
  return new URL("/supabase", origin).toString();
}

/**
 * The session cookie's name. Supabase names it after the URL the client was made with, and the
 * server's client uses the stack's own URL, so the browser asks for that name explicitly.
 */
export function sessionStorageKey(serverSupabaseUrl: string): string {
  return `sb-${new URL(serverSupabaseUrl).hostname.split(".")[0] ?? ""}-auth-token`;
}
