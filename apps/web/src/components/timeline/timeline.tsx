"use client";

import type { TimelineEntry } from "@leadline/core";
import { INTERACTION_LABELS, type ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useId } from "react";
import { labelOf } from "@/lib/format.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { LogActivity } from "./log-activity.tsx";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function duration(seconds: number): string {
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${String(minutes)} min`
    : `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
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
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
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
