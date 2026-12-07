"use client";

import { createBrowserClient } from "@supabase/ssr";
import { browserSupabaseUrl, sessionStorageKey } from "./urls.ts";

// Next inlines NEXT_PUBLIC_ variables only where they're written out in full like this.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Supabase in the browser, signed in as the visitor through the session cookies the server set.
 * Used for Realtime only (task 5.5): reads and writes go through tRPC and the services.
 */
export function supabaseBrowser() {
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set.",
    );
  }
  // One client per page: createBrowserClient returns the same instance on every call.
  return createBrowserClient(browserSupabaseUrl(window.location.origin), key, {
    cookieOptions: { name: sessionStorageKey(url) },
  });
}
