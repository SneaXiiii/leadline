import { Readable } from "node:stream";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** The biggest file an import accepts. The storage bucket enforces the same number. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * Where uploaded spreadsheets are kept until the worker has imported them. Browsers send the
 * file straight to storage with a one-time upload URL, so big files never pass through the app.
 */
export interface FileStore {
  /** A one-time address the browser can PUT one file to, at exactly this path. */
  createUploadUrl(path: string): Promise<string>;
  /** Stores a file from the server side (tests, scripts). */
  put(path: string, bytes: Uint8Array, contentType?: string): Promise<void>;
  /** The stored file's size in bytes, or null when nothing is stored at the path. */
  size(path: string): Promise<number | null>;
  read(path: string): Promise<Readable>;
  remove(path: string): Promise<void>;
}

export class FileNotFoundError extends Error {
  constructor(path: string) {
    super(`No file is stored at ${path}`);
    this.name = "FileNotFoundError";
  }
}

/** Files held in memory, for tests. `createUploadUrl` hands back a `memory://` address. */
export class MemoryFileStore implements FileStore {
  private files = new Map<string, Buffer>();

  async createUploadUrl(path: string): Promise<string> {
    return `memory://${path}`;
  }

  async put(path: string, bytes: Uint8Array): Promise<void> {
    this.files.set(path, Buffer.from(bytes));
  }

  async size(path: string): Promise<number | null> {
    return this.files.get(path)?.length ?? null;
  }

  async read(path: string): Promise<Readable> {
    const bytes = this.files.get(path);
    if (!bytes) throw new FileNotFoundError(path);
    // In pieces, the way a real download arrives.
    const pieces: Buffer[] = [];
    for (let i = 0; i < bytes.length; i += 64 * 1024) pieces.push(bytes.subarray(i, i + 64 * 1024));
    return Readable.from(pieces, { objectMode: false });
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }
}

export const IMPORTS_BUCKET = "imports";

/**
 * Supabase Storage, in a private bucket. Used by the running app in every environment,
 * local included: the web app and the worker are separate processes and both need the file.
 */
export class SupabaseFileStore implements FileStore {
  private client: SupabaseClient;
  private bucketReady?: Promise<void>;

  constructor(
    url: string,
    secretKey: string,
    private readonly bucket = IMPORTS_BUCKET,
  ) {
    this.client = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  /** Creates the bucket the first time it is needed (a fresh database has none). */
  private ready(): Promise<void> {
    this.bucketReady ??= (async () => {
      const { error } = await this.client.storage.createBucket(this.bucket, {
        public: false,
        fileSizeLimit: MAX_UPLOAD_BYTES,
      });
      if (error && !/already exists/i.test(error.message)) throw error;
    })().catch((err) => {
      this.bucketReady = undefined;
      throw err;
    });
    return this.bucketReady;
  }

  private get files() {
    return this.client.storage.from(this.bucket);
  }

  async createUploadUrl(path: string): Promise<string> {
    await this.ready();
    const { data, error } = await this.files.createSignedUploadUrl(path);
    if (error) throw error;
    return data.signedUrl;
  }

  async put(path: string, bytes: Uint8Array, contentType = "application/octet-stream") {
    await this.ready();
    const { error } = await this.files.upload(path, bytes, { contentType, upsert: true });
    if (error) throw error;
  }

  async size(path: string): Promise<number | null> {
    await this.ready();
    const slash = path.lastIndexOf("/");
    const { data, error } = await this.files.list(path.slice(0, Math.max(slash, 0)), {
      search: path.slice(slash + 1),
    });
    if (error) throw error;
    const file = data.find((entry) => entry.name === path.slice(slash + 1));
    const size = file?.metadata?.size;
    return typeof size === "number" ? size : null;
  }

  async read(path: string): Promise<Readable> {
    await this.ready();
    const { data, error } = await this.files.download(path);
    if (error || !data) throw new FileNotFoundError(path);
    return Readable.fromWeb(data.stream() as Parameters<typeof Readable.fromWeb>[0]);
  }

  async remove(path: string): Promise<void> {
    await this.ready();
    const { error } = await this.files.remove([path]);
    if (error) throw error;
  }
}

/** The app's file store, from the Supabase variables in the environment. */
export function supabaseFileStoreFromEnv(
  env: Record<string, string | undefined> = process.env,
): SupabaseFileStore {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set to store files");
  }
  return new SupabaseFileStore(url, key);
}
