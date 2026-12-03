import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { muted } from "@/lib/ui";
import { getLead } from "@/modules/leads/list";

export const metadata: Metadata = { title: "Lead · Leadline" };

const SOURCE_KINDS: Record<string, string> = {
  google_sheet: "Google Sheet",
  excel_online: "Excel on OneDrive",
  upload_xlsx: "Uploaded Excel file",
  upload_csv: "Uploaded CSV file",
};

const dateTime = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function LeadPage({ params }: PageProps<"/leads/[id]">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-6">
      <Link href="/leads" className="text-sm text-zinc-500 hover:underline">
        ← All leads
      </Link>
      <Suspense fallback={<p className={`mt-6 text-sm ${muted}`}>Loading…</p>}>
        <Lead params={params} />
      </Suspense>
    </main>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-4 border-b border-zinc-100 py-2.5 text-sm dark:border-zinc-900">
      <dt className={muted}>{label}</dt>
      <dd className="col-span-2 break-words" dir="auto">
        {children || <span className={muted}>—</span>}
      </dd>
    </div>
  );
}

function NeedsReview({ problem }: { problem: { raw: string; problem: string } }) {
  return (
    <span>
      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
        {problem.raw}
      </span>
      <span className={`ml-2 text-xs ${muted}`}>
        Needs review: {problem.problem.toLowerCase()}.
      </span>
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `${title.toLowerCase().replaceAll(" ", "-")}-heading`;
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="mb-1 text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

async function Lead({ params }: Pick<PageProps<"/leads/[id]">, "params">) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  if (!user.membership) redirect("/welcome");
  const lead = await getLead(getDb(), user, id);
  if (!lead) {
    return (
      <p role="alert" className={`mt-6 text-sm ${muted}`}>
        This lead doesn&apos;t exist, or it was merged into another one.
      </p>
    );
  }
  const custom = Object.entries(lead.custom).sort(([a], [b]) => a.localeCompare(b));

  return (
    <>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight" dir="auto">
        {lead.name || lead.company || lead.email || lead.phone || "(no name)"}
      </h1>
      <p className={`mt-1 text-sm ${muted}`}>
        {lead.status}
        {lead.company && lead.name ? ` · ${lead.company}` : ""}
      </p>

      <Section title="Details">
        <dl>
          <Field label="Name">{lead.name}</Field>
          <Field label="Company">{lead.company}</Field>
          <Field label="Phone">
            {lead.review.phone ? (
              <NeedsReview problem={lead.review.phone} />
            ) : (
              lead.phone && (
                <a href={`tel:${lead.phone}`} className="hover:underline">
                  {lead.phone}
                </a>
              )
            )}
          </Field>
          <Field label="Email">
            {lead.review.email ? (
              <NeedsReview problem={lead.review.email} />
            ) : (
              lead.email && (
                <a href={`mailto:${lead.email}`} className="hover:underline">
                  {lead.email}
                </a>
              )
            )}
          </Field>
          <Field label="Status">{lead.status}</Field>
          <Field label="Owner">{lead.ownerName ?? lead.ownerEmail}</Field>
          <Field label="Timezone">{lead.timezone}</Field>
          <Field label="Last contacted">
            {lead.lastContactedAt && dateTime.format(lead.lastContactedAt)}
          </Field>
          <Field label="Added">{dateTime.format(lead.createdAt)}</Field>
          <Field label="Last changed">{dateTime.format(lead.updatedAt)}</Field>
        </dl>
      </Section>

      <Section title="Custom fields">
        {custom.length === 0 ? (
          <p className={`py-2 text-sm ${muted}`}>
            None. Sheet columns that aren&apos;t mapped to a lead field show up here.
          </p>
        ) : (
          <dl>
            {custom.map(([name, value]) => (
              <Field key={name} label={name}>
                {value == null ? "" : String(value)}
              </Field>
            ))}
          </dl>
        )}
      </Section>

      <Section title="Source">
        {lead.origins.length === 0 ? (
          <p className={`py-2 text-sm ${muted}`}>Added by hand, not from a sheet.</p>
        ) : (
          <ul>
            {lead.origins.map((origin) => (
              <li
                key={origin.sourceId}
                className="border-b border-zinc-100 py-2.5 text-sm dark:border-zinc-900"
              >
                <Link
                  href={`/leads?sourceId=${origin.sourceId}`}
                  className="font-medium hover:underline"
                >
                  {origin.sourceName}
                </Link>
                <span className={`block text-xs ${muted}`}>
                  {SOURCE_KINDS[origin.kind]}
                  {origin.tab ? ` · tab "${origin.tab}"` : ""}
                  {origin.rowNumber ? ` · row ${origin.rowNumber}` : ""}
                  {` · imported ${dateTime.format(origin.importedAt)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
