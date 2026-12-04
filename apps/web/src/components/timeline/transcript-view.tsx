"use client";

import { Alert } from "@leadline/ui/alert";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/** A call's transcript, folded away until someone opens it; the text loads then. */
export function TranscriptView({ id, fileName }: { id: string; fileName: string }) {
  const trpc = useTRPC();
  const [open, setOpen] = useState(false);
  const transcript = useQuery({ ...trpc.timeline.transcript.queryOptions({ id }), enabled: open });
  return (
    <details
      className="rounded-md border px-3 py-2 text-sm"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer font-medium">
        Transcript <span className="font-normal text-muted-foreground">({fileName})</span>
      </summary>
      <div className="mt-2">
        {transcript.error ? <Alert tone="error">{transcript.error.message}</Alert> : null}
        {transcript.data ? (
          <p className="max-h-80 overflow-auto break-words whitespace-pre-line">
            {transcript.data.text}
          </p>
        ) : open ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : null}
      </div>
    </details>
  );
}
