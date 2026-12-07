/**
 * Outgoing HTTP GETs, for the few places Leadline fetches something itself (a Google Sheet by its
 * share link). Redirects are followed by hand so every hop is checked against an allowlist of
 * hosts. The real client uses Node's fetch; tests replay recorded responses through the same
 * redirect handling with `ReplayHttpClient`.
 */
export interface HttpResponse {
  status: number;
  /** The URL that answered, after redirects. */
  url: string;
  contentType: string;
  body: Uint8Array;
}

export interface HttpGetOptions {
  /** Every URL, including redirects, must be https on one of these hosts (or their subdomains). */
  allowedHosts: readonly string[];
  maxBytes: number;
  timeoutMs?: number;
}

export interface HttpClient {
  get(url: string, options: HttpGetOptions): Promise<HttpResponse>;
}

export class HttpTooLargeError extends Error {}

/** A request or redirect to a URL that isn't allowed; `url` says where it was going. */
export class HttpBlockedError extends Error {
  readonly url: string;
  constructor(url: string) {
    super("Blocked a request to a host that isn't allowed.");
    this.url = url;
  }
}

const MAX_REDIRECTS = 3;

/** True if `url` is https on an allowed host or a subdomain of one, with no port or login. */
export function isAllowedUrl(url: string, allowedHosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/** One request, no redirects followed. */
interface Hop {
  status: number;
  location: string | null;
  contentType: string;
  body: () => Promise<Uint8Array>;
  discard: () => Promise<void>;
}

async function follow(
  url: string,
  { allowedHosts }: HttpGetOptions,
  once: (url: string) => Promise<Hop>,
): Promise<HttpResponse> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!isAllowedUrl(current, allowedHosts)) throw new HttpBlockedError(current);
    const response = await once(current);
    if (response.status >= 300 && response.status < 400 && response.location) {
      await response.discard();
      current = new URL(response.location, current).toString();
      continue;
    }
    return {
      status: response.status,
      url: current,
      contentType: response.contentType,
      body: await response.body(),
    };
  }
  throw new HttpBlockedError(current);
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length") ?? "0") > maxBytes) {
    await response.body?.cancel();
    throw new HttpTooLargeError();
  }
  if (!response.body) return new Uint8Array();
  const reader: ReadableStreamDefaultReader<Uint8Array> = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new HttpTooLargeError();
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** The real client: Node's fetch, size and time capped. */
export const fetchHttpClient: HttpClient = {
  get(url, options) {
    const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
    return follow(url, options, async (current) => {
      const response = await fetch(current, { redirect: "manual", signal });
      return {
        status: response.status,
        location: response.headers.get("location"),
        contentType: response.headers.get("content-type") ?? "",
        body: () => readCapped(response, options.maxBytes),
        discard: async () => {
          await response.body?.cancel();
        },
      };
    });
  },
};

/** A recorded response, as stored for tests. */
export interface RecordedResponse {
  status: number;
  contentType: string;
  /** For redirects. */
  location?: string;
  body: string;
}

/** Answers from recorded responses keyed by URL, and remembers every URL requested. */
export class ReplayHttpClient implements HttpClient {
  readonly requests: string[] = [];

  private readonly responses: Readonly<Record<string, RecordedResponse>>;

  constructor(responses: Readonly<Record<string, RecordedResponse>>) {
    this.responses = responses;
  }

  get(url: string, options: HttpGetOptions): Promise<HttpResponse> {
    return follow(url, options, (current) => {
      this.requests.push(current);
      const recorded = this.responses[current];
      if (!recorded) return Promise.reject(new Error(`no recorded response for ${current}`));
      const bytes = new TextEncoder().encode(recorded.body);
      return Promise.resolve({
        status: recorded.status,
        location: recorded.location ?? null,
        contentType: recorded.contentType,
        body: () =>
          bytes.byteLength > options.maxBytes
            ? Promise.reject(new HttpTooLargeError())
            : Promise.resolve(bytes),
        discard: () => Promise.resolve(),
      });
    });
  }
}
