import type { Metadata } from "next";
import { Suspense } from "react";
import { requireMember } from "@/lib/session.ts";
import { TasksPanel } from "./tasks-panel.tsx";

export const metadata: Metadata = { title: "Tasks · Leadline" };

export default async function TasksPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
      <p className="text-muted-foreground">
        &ldquo;Today&rdquo; is in {member.workspaceTimezone.replace("_", " ")} time.
      </p>
      <Suspense>
        <TasksPanel />
      </Suspense>
    </main>
  );
}
