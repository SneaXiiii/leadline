import { can } from "@leadline/core";
import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordList } from "@/components/record-list/record-list.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Cases · Leadline" };

export default async function CasesPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Cases</h1>
      <Suspense>
        <RecordList
          type="case"
          canExport={can(member.role, "records.export")}
          canAssign={can(member.role, "records.assign")}
        />
      </Suspense>
    </main>
  );
}
