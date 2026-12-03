import type { Metadata } from "next";
import { requireMember } from "@/lib/session.ts";
import { TeamPanel } from "./team-panel.tsx";

export const metadata: Metadata = { title: "Team · Leadline" };

export default async function TeamPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
      <TeamPanel isAdmin={member.role === "admin"} currentUserId={member.userId} />
    </main>
  );
}
