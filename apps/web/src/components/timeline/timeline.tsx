"use client";

import type { TimelineEntry } from "@leadline/core";
import { INTERACTION_LABELS, type ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useId } from "react";
import { labelOf } from "@/lib/format.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { ATTACHMENT_ACCEPT, TRANSCRIPT_ACCEPT, UploadButton } from "./upload-button.tsx";
import { LogActivity } from "./log-activity.tsx";
import { TranscriptView } from "./transcript-view.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function duration(seconds: number): string {
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${String(minutes)} min`
    : `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
}

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The line under an entry's title: direction, outcome, duration. */
function details(entry: TimelineEntry): string {
  return [
    entry.direction === "inbound" ? "Inbound" : entry.direction === "outbound" ? "Outbound" : "",
    entry.callOutcome ? labelOf(entry.callOutcome) : "",
    entry.durationSeconds !== null ? duration(entry.durationSeconds) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A record's timeline, newest first, with a button to log something new. */
export function Timeline({ record }: { record: { type: ListType; id: string } }) {
  const trpc = useTRPC();
  const headingId = useId();
  const timeline = useInfiniteQuery(
    trpc.timeline.list.infiniteQueryOptions(
      { record, limit: 20 },
      { getNextPageParam: (page) => page.nextCursor ?? undefined },
    ),
  );
  const entries = timeline.data?.pages.flatMap((page) => page.entries) ?? [];

  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-lg font-semibold">
          Timeline
        </h2>
        <LogActivity record={record} />
      </div>
      {timeline.error ? <Alert tone="error">{timeline.error.message}</Alert> : null}
      {timeline.isPending ? (
        <LoadingLines />
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing logged yet. Use Log activity to record a call, email, meeting or note.
        </p>
      ) : (
        <ol className="grid divide-y" aria-label="Timeline entries, newest first">
          {entries.map((entry) => (
            <li key={entry.id} className="grid gap-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">
                  {INTERACTION_LABELS[entry.type]}
                  {details(entry) ? (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {details(entry)}
                    </span>
                  ) : null}
                </span>
                <span className="text-sm text-muted-foreground">
                  {entry.author} ·{" "}
                  <time dateTime={entry.occurredAt.toISOString()}>
                    {when.format(entry.occurredAt)}
                  </time>
                </span>
              </div>
              {entry.subject ? (
                <p className="text-sm font-medium break-words">{entry.subject}</p>
              ) : null}
              {entry.body ? (
                <p className="text-sm break-words whitespace-pre-line">{entry.body}</p>
              ) : null}
              {entry.attachments.length ? (
                <ul className="grid gap-1 text-sm" aria-label="Files">
                  {entry.attachments.map((file) => (
                    <li key={file.id}>
                      <a
                        href={`/api/attachments/${file.id}`}
                        className="underline underline-offset-4"
                      >
                        {file.fileName}
                      </a>{" "}
                      <span className="text-muted-foreground">({fileSize(file.sizeBytes)})</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {entry.transcript ? (
                <TranscriptView
                  id={entry.transcript.id}
                  fileName={entry.transcript.sourceFileName}
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <UploadButton
                  endpoint="/api/attachments"
                  interactionId={entry.id}
                  label="Attach file"
                  accept={ATTACHMENT_ACCEPT}
                />
                {entry.type === "call" && !entry.transcript ? (
                  <UploadButton
                    endpoint="/api/transcripts"
                    interactionId={entry.id}
                    label="Add transcript"
                    accept={TRANSCRIPT_ACCEPT}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      {timeline.hasNextPage ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={timeline.isFetchingNextPage}
            onClick={() => {
              void timeline.fetchNextPage();
            }}
          >
            {timeline.isFetchingNextPage ? "Loading…" : "Show older"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
