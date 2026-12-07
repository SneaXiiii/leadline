import { can } from "@leadline/core";
import { Button } from "@leadline/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NextLead } from "@/components/queue/next-lead.tsx";
import { RecordList } from "@/components/record-list/record-list.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Leads · Leadline" };

export default async function LeadsPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        <div className="flex flex-wrap items-center gap-2">
          {can(member.role, "leads.call") ? <NextLead /> : null}
          {can(member.role, "records.merge") ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/duplicates?type=lead">Find duplicates</Link>
            </Button>
          ) : null}
          {can(member.role, "imports.manage") ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/imports/new">Import</Link>
            </Button>
          ) : null}
        </div>
      </div>
      <Suspense>
        <RecordList
          type="lead"
          canExport={can(member.role, "records.export")}
          canAssign={can(member.role, "records.assign")}
          canImport={can(member.role, "imports.manage")}
        />
      </Suspense>
    </main>
  );
}
