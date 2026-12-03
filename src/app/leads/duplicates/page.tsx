import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/db";
import { hasRole } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { muted } from "@/lib/ui";
import { DuplicateGroupCard } from "@/modules/leads/duplicate-forms";
import { listDuplicateGroups } from "@/modules/leads/duplicates";

export const metadata: Metadata = { title: "Duplicates · Leadline" };

const PAGE_SIZE = 20;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default function DuplicatesPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-6">
      <Link href="/leads" className="text-sm text-zinc-500 hover:underline">
        ← All leads
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Possible duplicates</h1>
      <Suspense fallback={<p className={`mt-6 text-sm ${muted}`}>Loading…</p>}>
        <Duplicates />
      </Suspense>
    </main>
  );
}

async function Duplicates() {
  const user = await requireUser();
  if (!hasRole(user, "manager")) {
    return (
      <p role="alert" className={`mt-6 text-sm ${muted}`}>
        You don&apos;t have access to this page. Only managers and admins can merge leads.
      </p>
    );
  }
  // Always the first groups: a merged or dismissed group drops out and the next one moves up.
  const { total, groups } = await listDuplicateGroups(getDb(), user, { limit: PAGE_SIZE });

  return (
    <>
      <p className={`mt-1 text-sm ${muted}`} data-testid="duplicate-count">
        {total === 0
          ? "No duplicates waiting. Leads that share a phone number or an email show up here."
          : `${total.toLocaleString("en")} ${total === 1 ? "group" : "groups"} of leads share a phone number or an email.` +
            (total > groups.length ? ` Showing the first ${groups.length}.` : "")}
      </p>
      <div className="mt-6 flex flex-col gap-4">
        {groups.map((group) => (
          <DuplicateGroupCard
            key={`${group.field}:${group.value}`}
            field={group.field}
            value={group.value}
            leads={group.leads.map((lead) => ({
              id: lead.id,
              name: lead.name,
              company: lead.company,
              phone: lead.phone,
              email: lead.email,
              status: lead.status,
              ownerName: lead.ownerName,
              added: day.format(lead.createdAt),
              activityCount: lead.activityCount,
            }))}
          />
        ))}
      </div>
    </>
  );
}
