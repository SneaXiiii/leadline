import type { Metadata } from "next";
import { requireMember } from "@/lib/session.ts";
import { DashboardPanel } from "./dashboard-panel.tsx";

export const metadata: Metadata = { title: "Dashboard · Leadline" };

export default async function DashboardPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-muted-foreground">
        Welcome{member.fullName ? `, ${member.fullName}` : ""}. &ldquo;Today&rdquo; is in{" "}
        {member.workspaceTimezone.replace("_", " ")} time.
      </p>
      <DashboardPanel />
    </main>
  );
}
