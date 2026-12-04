"use client";

import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/** Files people may attach; the server checks the real content as well. */
export const ATTACHMENT_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.xlsx,.pptx,.mp3,.wav,.ogg,.m4a,.txt,.csv,.vtt,.srt";
export const TRANSCRIPT_ACCEPT = ".txt,.docx,.vtt,.srt";

/**
 * A button that picks one file and posts it to `endpoint` for a timeline entry, then refreshes
 * the timeline. Used for "Attach file" and "Add transcript".
 */
export function UploadButton({
  endpoint,
  interactionId,
  label,
  accept,
}: {
  endpoint: "/api/attachments" | "/api/transcripts";
  interactionId: string;
  label: string;
  accept: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const upload = async (file: File) => {
    setBusy(true);
    setError(undefined);
    const form = new FormData();
    form.set("interactionId", interactionId);
    form.set("file", file);
    try {
      const response = await fetch(endpoint, { method: "POST", body: form });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "That file didn't upload. Try again.");
        return;
      }
      await queryClient.invalidateQueries({ queryKey: trpc.timeline.list.pathKey() });
    } catch {
      setError("That file didn't upload. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="grid gap-2">
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            input.current?.click();
          }}
        >
          {busy ? "Uploading…" : label}
        </Button>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
