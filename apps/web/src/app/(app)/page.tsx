import type { Metadata } from "next";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Dashboard · Leadline" };

export default async function DashboardPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-muted-foreground">
        Welcome{member.fullName ? `, ${member.fullName}` : ""}. Nothing here yet: your tasks,
        callbacks and recent records will show up here as you work.
      </p>
    </main>
  );
}
