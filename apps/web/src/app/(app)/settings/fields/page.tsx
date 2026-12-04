import type { Metadata } from "next";
import { requireMember } from "@/lib/session.ts";
import { FieldsPanel } from "./fields-panel.tsx";

export const metadata: Metadata = { title: "Custom fields · Leadline" };

export default async function FieldsPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Custom fields</h1>
        <p className="text-muted-foreground">
          Extra fields for each kind of record. They appear in forms, lists, filters and detail
          pages.
        </p>
      </div>
      <FieldsPanel isAdmin={member.role === "admin"} />
    </main>
  );
}
