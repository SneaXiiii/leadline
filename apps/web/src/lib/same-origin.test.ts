import { describe, expect, test } from "vitest";
import { fromThisSite, siteOrigin } from "./same-origin.ts";

const post = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/imports", { method: "POST", headers });

describe("siteOrigin", () => {
  test("is the address the browser used", () => {
    expect(siteOrigin(post({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(siteOrigin(post({ host: "192.168.1.7:3000" }))).toBe("http://192.168.1.7:3000");
    expect(
      siteOrigin(post({ host: "calm-river.trycloudflare.com", "x-forwarded-proto": "https" })),
    ).toBe("https://calm-river.trycloudflare.com");
  });
});

describe("fromThisSite", () => {
  test("accepts the app's own pages, however the browser reached them", () => {
    expect(fromThisSite(post({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(
      true,
    );
    expect(
      fromThisSite(post({ host: "192.168.1.7:3000", origin: "http://192.168.1.7:3000" })),
    ).toBe(true);
    // A Cloudflare tunnel: https in the browser, http to the app, the tunnel's host passed on.
    const tunnel = "calm-river.trycloudflare.com";
    expect(fromThisSite(post({ host: tunnel, origin: `https://${tunnel}` }))).toBe(true);
    expect(
      fromThisSite(
        post({ host: "localhost:3000", "x-forwarded-host": tunnel, origin: `https://${tunnel}` }),
      ),
    ).toBe(true);
    // No Origin: not a cross-site browser request (e.g. a script on this machine).
    expect(fromThisSite(post({ host: "localhost:3000" }))).toBe(true);
  });

  test("refuses another site's pages", () => {
    expect(fromThisSite(post({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(
      false,
    );
    expect(
      fromThisSite(
        post({ host: "calm-river.trycloudflare.com", origin: "https://other.trycloudflare.com" }),
      ),
    ).toBe(false);
    expect(fromThisSite(post({ host: "localhost:3000", origin: "null" }))).toBe(false);
  });
});
