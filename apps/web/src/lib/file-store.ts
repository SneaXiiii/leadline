import "server-only";
import type { FileStore } from "@leadline/core";
import { createSupabaseAdminClient } from "./supabase/server.ts";

const BUCKET = "attachments";

/** Attachments in the private Supabase Storage bucket, reached with the server's secret key. */
export function supabaseFileStore(): FileStore {
  const bucket = () => createSupabaseAdminClient().storage.from(BUCKET);
  return {
    async put(path, bytes, contentType) {
      const { error } = await bucket().upload(path, bytes, { contentType, upsert: false });
      if (error) throw error;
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
