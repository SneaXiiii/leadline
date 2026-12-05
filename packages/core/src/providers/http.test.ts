import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchHttpClient, HttpBlockedError, HttpTooLargeError } from "./http.ts";

const options = { allowedHosts: ["docs.google.com", "googleusercontent.com"], maxBytes: 10 };

/** Stubs fetch with responses by URL, and records the URLs fetched. */
function stubFetch(responses: Record<string, () => Response>): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    const make = responses[url];
    return make ? Promise.resolve(make()) : Promise.reject(new Error(`unexpected ${url}`));
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchHttpClient", () => {
  test("follows redirects between allowed hosts and returns the body", async () => {
    const asked = stubFetch({
      "https://docs.google.com/a": () =>
        new Response(null, {
          status: 307,
          headers: { location: "https://x.googleusercontent.com/b" },
        }),
      "https://x.googleusercontent.com/b": () =>
        new Response("a,b\n1,2", { headers: { "content-type": "text/csv" } }),
    });
    const response = await fetchHttpClient.get("https://docs.google.com/a", options);
    expect(response).toMatchObject({
      status: 200,
      url: "https://x.googleusercontent.com/b",
      contentType: "text/csv",
    });
    expect(new TextDecoder().decode(response.body)).toBe("a,b\n1,2");
    expect(asked).toEqual(["https://docs.google.com/a", "https://x.googleusercontent.com/b"]);
  });

  test("never fetches a redirect to another host, a plain-http URL or a fourth redirect", async () => {
    const asked = stubFetch({
      "https://docs.google.com/a": () =>
        new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }),
    });
    await expect(fetchHttpClient.get("https://docs.google.com/a", options)).rejects.toThrow(
      HttpBlockedError,
    );
    expect(asked).toEqual(["https://docs.google.com/a"]);

    const loop = stubFetch({
      "https://docs.google.com/a": () =>
        new Response(null, { status: 302, headers: { location: "/a" } }),
    });
    await expect(fetchHttpClient.get("https://docs.google.com/a", options)).rejects.toThrow(
      HttpBlockedError,
    );
    expect(loop).toHaveLength(4);
  });

  test("stops reading past the size limit, declared or not", async () => {
    stubFetch({
      "https://docs.google.com/declared": () =>
        new Response("x".repeat(11), { headers: { "content-length": "11" } }),
      "https://docs.google.com/streamed": () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(6));
              controller.enqueue(new Uint8Array(6));
              controller.close();
            },
          }),
        ),
    });
    await expect(fetchHttpClient.get("https://docs.google.com/declared", options)).rejects.toThrow(
      HttpTooLargeError,
    );
    await expect(fetchHttpClient.get("https://docs.google.com/streamed", options)).rejects.toThrow(
      HttpTooLargeError,
    );
  });
});
