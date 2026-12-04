import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordList } from "@/components/record-list/record-list.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Contacts · Leadline" };

export default async function ContactsPage() {
  await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Contacts</h1>
      <Suspense>
        <RecordList type="contact" />
      </Suspense>
    </main>
  );
}
