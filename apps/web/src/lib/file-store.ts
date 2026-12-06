import "server-only";
import type { FileStore } from "@leadline/core";
import { createSupabaseAdminClient } from "./supabase/server.ts";

/** The private buckets: timeline attachments, and sheets being imported. */
export type Bucket = "attachments" | "imports";

/** Files in a private Supabase Storage bucket, reached with the server's secret key. */
export function supabaseFileStore(name: Bucket = "attachments"): FileStore {
  const bucket = () => createSupabaseAdminClient().storage.from(name);
  return {
    async put(path, bytes, contentType) {
      const { error } = await bucket().upload(path, bytes, { contentType, upsert: false });
      if (error) throw error;
    },
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error) throw error;
      return new Uint8Array(await data.arrayBuffer());
    },
    async signedUrl(path, seconds, downloadAs) {
      // Always as a download: nothing uploaded is ever rendered as a page on our origin.
      const { data, error } = await bucket().createSignedUrl(path, seconds, {
        download: downloadAs ?? true,
      });
      if (error) throw error;
      return data.signedUrl;
    },
  };
}
