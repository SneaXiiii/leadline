import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Settings · Leadline" };

const PAGES = [
  {
    href: "/settings/workflow",
    title: "Pipelines and cases",
    text: "Deal pipelines and their stages, case statuses and priorities.",
  },
  {
    href: "/settings/fields",
    title: "Custom fields",
    text: "Extra fields for contacts, companies, leads, deals and cases.",
  },
] as const;

export default async function SettingsPage() {
  const member = await requireMember();
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">
          {member.role === "admin"
            ? "How this workspace is set up."
            : "How this workspace is set up. Only admins can change these."}
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {PAGES.map((page) => (
          <li key={page.href} className="rounded-xl border p-4">
            <Link href={page.href} className="font-medium underline-offset-4 hover:underline">
              {page.title}
            </Link>
            <p className="mt-1 text-sm text-muted-foreground">{page.text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
