import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordList } from "@/components/record-list/record-list.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Deals · Leadline" };

export default async function DealsPage() {
  await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Deals</h1>
      <Suspense>
        <RecordList type="deal" />
      </Suspense>
    </main>
  );
}
