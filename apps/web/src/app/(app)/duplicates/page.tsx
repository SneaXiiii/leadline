import { can } from "@leadline/core";
import type { Metadata } from "next";
import { DuplicatesPanel } from "@/components/duplicates/duplicates-panel.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Duplicates · Leadline" };

export default async function DuplicatesPage({ searchParams }: PageProps<"/duplicates">) {
  const member = await requireMember();
  const type = (await searchParams).type === "lead" ? "lead" : "contact";
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Duplicates</h1>
        <p className="text-muted-foreground">
          Records that share an email or a phone number. Merging keeps one, takes the values you
          choose from the other, and shows both timelines on the one kept.
        </p>
      </div>
      {can(member.role, "records.merge") ? (
        <DuplicatesPanel type={type} />
      ) : (
        <p>Only admins and managers can merge records.</p>
      )}
    </main>
  );
}
