import { describe, expect, test } from "vitest";
import { browserSupabaseUrl, sessionStorageKey } from "./urls.ts";

describe("Supabase from the browser", () => {
  test("goes through the app, whatever address the page was opened on", () => {
    expect(browserSupabaseUrl("http://localhost:3000")).toBe("http://localhost:3000/supabase");
    expect(browserSupabaseUrl("http://192.168.1.20:3000")).toBe(
      "http://192.168.1.20:3000/supabase",
    );
    expect(browserSupabaseUrl("https://calm-river.trycloudflare.com")).toBe(
      "https://calm-river.trycloudflare.com/supabase",
    );
  });

  test("reads the session cookie the server wrote", () => {
    // What supabase-js calls it for the server's URL.
    expect(sessionStorageKey("http://127.0.0.1:54321")).toBe("sb-127-auth-token");
    expect(sessionStorageKey("https://abcd.supabase.co")).toBe("sb-abcd-auth-token");
  });
});
