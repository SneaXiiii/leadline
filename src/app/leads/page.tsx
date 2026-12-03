import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { hasRole } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { button, muted } from "@/lib/ui";
import { LeadTable, type ClientLead } from "@/modules/leads/lead-table";
import { leadFilterOptions, listLeads, listViews, normalizeQuery } from "@/modules/leads/list";

export const metadata: Metadata = { title: "Leads · Leadline" };

export default function LeadsPage({ searchParams }: PageProps<"/leads">) {
  return (
    // The list fills the window and scrolls inside itself, so the header row stays put.
    <main className="flex h-dvh w-full flex-col gap-3 p-4 sm:p-6">
      <Suspense fallback={<p className={`text-sm ${muted}`}>Loading…</p>}>
        <Leads searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Leads({ searchParams }: Pick<PageProps<"/leads">, "searchParams">) {
  const [params, user] = await Promise.all([searchParams, requireUser()]);
  if (!user.membership) redirect("/welcome");
  const db = getDb();
  const query = normalizeQuery(params);
  const [page, options, views] = await Promise.all([
    listLeads(db, user, { ...query, offset: 0, limit: 100 }),
    leadFilterOptions(db, user),
    listViews(db, user),
  ]);
  // Dates cross to the browser as text.
  const rows: ClientLead[] = page.rows.map((row) => ({
    ...row,
    lastContactedAt: row.lastContactedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <Link href="/" className="text-sm text-zinc-500 hover:underline">
            ← Back
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        </div>
        {hasRole(user, "manager") && (
          <div className="flex gap-2">
            <Link href="/leads/duplicates" className={button}>
              Duplicates
            </Link>
            <Link href="/import" className={button}>
              Import
            </Link>
          </div>
        )}
      </div>
      <LeadTable
        initialQuery={query}
        initialPage={{ total: page.total, rows }}
        options={options}
        initialViews={views}
      />
    </>
  );
}
