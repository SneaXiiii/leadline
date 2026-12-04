import type { Metadata } from "next";
import { requireMember } from "@/lib/session.ts";
import { WorkflowPanel } from "./workflow-panel.tsx";

export const metadata: Metadata = { title: "Pipelines and cases · Leadline" };

export default async function WorkflowPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Pipelines and cases</h1>
        <p className="text-muted-foreground">
          Renaming keeps every record where it is: deals and cases show the new name at once.
        </p>
      </div>
      <WorkflowPanel isAdmin={member.role === "admin"} />
    </main>
  );
}
