/**
 * Where uploaded files live. The web app implements it with Supabase Storage (a private bucket,
 * the server's secret key); tests use the in-memory one below.
 */
export interface FileStore {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The file's bytes; rejects if there's nothing at `path`. */
  get(path: string): Promise<Uint8Array>;
  /** A link that works for `seconds`, for viewing or downloading the file. */
  signedUrl(path: string, seconds: number, downloadAs?: string): Promise<string>;
}

/** A FileStore in memory, for tests. */
export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();

  put(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.files.set(path, { bytes, contentType });
    return Promise.resolve();
  }

  get(path: string): Promise<Uint8Array> {
    const file = this.files.get(path);
    return file ? Promise.resolve(file.bytes) : Promise.reject(new Error(`no file at ${path}`));
  }

  signedUrl(path: string, seconds: number): Promise<string> {
    if (!this.files.has(path)) return Promise.reject(new Error(`no file at ${path}`));
    return Promise.resolve(`memory://${path}?expires=${String(seconds)}`);
  }
}
