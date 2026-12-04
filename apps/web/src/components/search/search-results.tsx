"use client";

import { INTERACTION_LABELS, MATCH_END, MATCH_START, type ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { TYPE_NAMES } from "@/components/record-form/quick-add.tsx";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const linkClass = "font-medium underline-offset-4 hover:underline";

/** Turns a snippet's match markers into <mark> highlights. */
function highlight(snippet: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let rest = snippet;
  while (rest) {
    const start = rest.indexOf(MATCH_START);
    const end = start < 0 ? -1 : rest.indexOf(MATCH_END, start);
    if (start < 0 || end < 0) {
      parts.push(rest);
      break;
    }
    parts.push(rest.slice(0, start));
    parts.push(
      <mark key={parts.length} className="rounded-sm bg-yellow-200 px-0.5 text-inherit">
        {rest.slice(start + MATCH_START.length, end)}
      </mark>,
    );
    rest = rest.slice(end + MATCH_END.length);
  }
  return parts;
}

interface RecordItem {
  type: ListType;
  id: string;
  name: string;
  detail: string | null;
}

interface TextItem {
  interactionId: string;
  type: keyof typeof INTERACTION_LABELS;
  occurredAt: Date;
  snippet: string;
  record: { type: ListType; id: string; name: string } | null;
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section aria-label={title} className="grid gap-2 rounded-xl border p-4">
      <h2 className="font-semibold">{title}</h2>
      <ul className="grid divide-y">{children}</ul>
    </section>
  );
}

function RecordHits({ title, hits }: { title: string; hits: RecordItem[] }) {
  return (
    <Group title={title} count={hits.length}>
      {hits.map((hit) => (
        <li key={hit.id} className="grid py-2 first:pt-0 last:pb-0">
          <Link href={recordPath(hit.type, hit.id)} className={linkClass}>
            {hit.name || "(no name)"}
          </Link>
          {hit.detail ? (
            <span className="text-sm break-words text-muted-foreground">{hit.detail}</span>
          ) : null}
        </li>
      ))}
    </Group>
  );
}

function TextHits({ title, hits, label }: { title: string; hits: TextItem[]; label?: string }) {
  return (
    <Group title={title} count={hits.length}>
      {hits.map((hit) => (
        <li key={hit.interactionId} className="grid gap-1 py-2 first:pt-0 last:pb-0">
          <span className="flex flex-wrap items-baseline gap-x-2">
            {hit.record ? (
              <Link href={recordPath(hit.record.type, hit.record.id)} className={linkClass}>
                {hit.record.name || "(no name)"}
              </Link>
            ) : null}
            <span className="text-sm text-muted-foreground">
              {hit.record ? `${TYPE_NAMES[hit.record.type]} · ` : ""}
              {label ?? INTERACTION_LABELS[hit.type]} ·{" "}
              <time dateTime={hit.occurredAt.toISOString()}>{when.format(hit.occurredAt)}</time>
            </span>
          </span>
          <p className="text-sm break-words">{highlight(hit.snippet)}</p>
        </li>
      ))}
    </Group>
  );
}

/** Results for one query, grouped: records by name, then timeline entries and transcripts. */
export function SearchResults({ q }: { q: string }) {
  const trpc = useTRPC();
  const results = useQuery(trpc.search.all.queryOptions({ q }));

  if (results.error) return <Alert tone="error">{results.error.message}</Alert>;
  if (results.isPending) return <p className="text-sm text-muted-foreground">Searching…</p>;
  const { contacts, companies, leads, activities, transcripts } = results.data;
  const total =
    contacts.length + companies.length + leads.length + activities.length + transcripts.length;

  return (
    <div className="grid gap-4">
      <p role="status" className="text-sm text-muted-foreground">
        {total === 0
          ? `Nothing found for “${q}”.`
          : `${String(total)} ${total === 1 ? "match" : "matches"} for “${q}”.`}
      </p>
      <RecordHits title="Contacts" hits={contacts} />
      <RecordHits title="Companies" hits={companies} />
      <RecordHits title="Leads" hits={leads} />
      <TextHits title="Timeline" hits={activities} />
      <TextHits title="Call transcripts" hits={transcripts} label="Call transcript" />
    </div>
  );
}
