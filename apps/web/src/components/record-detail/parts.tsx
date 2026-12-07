import type { CaseSummary, DealSummary, RecordRef, Related } from "@leadline/core";
import type { FieldDefinitionInfo, ListType } from "@leadline/core/schemas";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { NoteView } from "@/components/home/note-view.tsx";
import { formatCustomValue, LIST_DEFINITIONS } from "@/components/record-list/definitions.ts";
import { formatDate, formatMoney } from "@/lib/format.ts";
import { listPath, recordPath } from "@/lib/record-paths.ts";
import { LiveRecord } from "./live-record.tsx";

const linkClass = "font-medium underline-offset-4 hover:underline";

/** The frame of every detail page: a way back to the list, the record's name, and its content. */
export function DetailPage({
  type,
  id,
  title,
  subtitle,
  actions,
  notice,
  children,
}: {
  type: ListType;
  /** The record's id: to note the visit for "Recently viewed" and keep the page live. */
  id: string;
  title: string;
  subtitle?: ReactNode;
  /** Buttons for the record, e.g. Edit. */
  actions?: ReactNode;
  /** A message about the record as a whole, under the header (e.g. who is calling a lead). */
  notice?: ReactNode;
  children: ReactNode;
}) {
  const list = LIST_DEFINITIONS[type];
  return (
    <main className="flex flex-col gap-6">
      <NoteView type={type} id={id} />
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href={listPath(type)} className={linkClass}>
          {list.title}
        </Link>
        <span aria-hidden="true" className="text-muted-foreground">
          {" "}
          /{" "}
        </span>
        <span aria-current="page" className="text-muted-foreground">
          {title}
        </span>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
          {subtitle ? <p className="text-muted-foreground">{subtitle}</p> : null}
          <LiveRecord type={type} id={id} />
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {notice}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        {children}
      </div>
    </main>
  );
}

/** A titled block on a detail page. */
export function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  /** A button beside the heading, e.g. "Add a deal". */
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
          {count !== undefined ? (
            <span className="ml-2 text-sm font-normal text-muted-foreground">{count}</span>
          ) : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The record's own fields, as label and value pairs. Blank values say so. */
export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid gap-3 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="grid gap-0.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words">
            {value === null || value === undefined || value === "" ? (
              <span className="text-muted-foreground">Not set</span>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A link to a related record, or null so Facts shows "Not set". */
export function RecordLink({ type, to }: { type: ListType; to: RecordRef | null }) {
  if (!to) return null;
  return (
    <Link href={recordPath(type, to.id)} className={linkClass}>
      {to.name || "(no name)"}
    </Link>
  );
}

/** A phone as typed, with its international form and a flag when it couldn't be read. */
export function Phone({
  raw,
  e164,
  invalid,
}: {
  raw: string | null;
  e164: string | null;
  invalid: boolean;
}) {
  if (!raw) return null;
  return (
    <>
      {raw}
      {e164 && e164 !== raw ? <span className="text-muted-foreground"> ({e164})</span> : null}
      {invalid ? (
        <span className="ml-2 rounded border border-destructive px-1.5 py-0.5 text-xs text-destructive">
          needs checking
        </span>
      ) : null}
    </>
  );
}

interface Item {
  id: string;
  label: string;
  meta: string[];
}

/** Related records as a list of links with a line of detail each. */
export function RelatedList({
  type,
  items,
  total,
  empty,
}: {
  type: ListType;
  items: Item[];
  total: number;
  empty: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <ul className="grid divide-y text-sm">
        {items.map((item) => (
          <li key={item.id} className="grid gap-0.5 py-2 first:pt-0 last:pb-0">
            <Link href={recordPath(type, item.id)} className={`${linkClass} break-words`}>
              {item.label || "(no name)"}
            </Link>
            {item.meta.filter(Boolean).length ? (
              <span className="text-muted-foreground">{item.meta.filter(Boolean).join(" · ")}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {total > items.length ? (
        <p className="text-sm text-muted-foreground">
          Showing the latest {items.length} of {total}.
        </p>
      ) : null}
    </>
  );
}

export function RelatedDeals({
  deals,
  action,
}: {
  deals: Related<DealSummary>;
  action?: ReactNode;
}) {
  return (
    <Section title="Deals" count={deals.total} action={action}>
      <RelatedList
        type="deal"
        total={deals.total}
        empty="No deals yet."
        items={deals.rows.map((deal) => ({
          id: deal.id,
          label: deal.name,
          meta: [
            deal.stage,
            formatMoney(deal.amountMinor, deal.currency),
            deal.expectedCloseDate ? `closes ${formatDate(deal.expectedCloseDate)}` : "",
          ],
        }))}
      />
    </Section>
  );
}

export function RelatedCases({
  cases,
  action,
}: {
  cases: Related<CaseSummary>;
  action?: ReactNode;
}) {
  return (
    <Section title="Cases" count={cases.total} action={action}>
      <RelatedList
        type="case"
        total={cases.total}
        empty="No cases yet."
        items={cases.rows.map((item) => ({
          id: item.id,
          label: item.subject,
          meta: [item.status, `${item.priority} priority`, `opened ${formatDate(item.createdAt)}`],
        }))}
      />
    </Section>
  );
}

/** Facts rows for the record type's custom fields. */
export function customFacts(
  fields: readonly FieldDefinitionInfo[],
  values: Record<string, unknown>,
): [string, ReactNode][] {
  return fields.map((field) => [field.label, formatCustomValue(field, values[field.key])]);
}

/** "4 Dec 2026 (call)", or blank if nobody has been in touch yet. */
export function lastContacted(at: Date | null, type: string | null): string {
  if (!at) return "";
  const kind = type === "whatsapp" ? "WhatsApp" : type;
  return kind ? `${formatDate(at)} (${kind})` : formatDate(at);
}
