import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { hasRole, ROLE_LABELS } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { devToolsEnabled } from "@/lib/env";
import { signOut } from "./login/actions";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Leadline</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          Your lead spreadsheet, as a shared pipeline.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  const user = await requireUser();
  if (!user.membership) redirect("/welcome");
  const buttonClass =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

  return (
    <div className="flex flex-col items-center gap-3">
      <p data-testid="current-user" className="text-sm">
        Signed in as <strong>{user.name ?? user.email}</strong>
        {" · "}
        {ROLE_LABELS[user.membership.role]} at {user.membership.workspaceName}
      </p>
      <div className="flex items-center gap-2">
        <Link href="/leads" className={buttonClass}>
          Leads
        </Link>
        {hasRole(user, "manager") && (
          <Link href="/import" className={buttonClass}>
            Import
          </Link>
        )}
        {hasRole(user, "admin") && (
          <Link href="/settings/team" className={buttonClass}>
            Team
          </Link>
        )}
        {devToolsEnabled() && (
          <Link href="/dev" className={buttonClass}>
            Dev tools
          </Link>
        )}
        <form action={signOut}>
          <button type="submit" className={buttonClass}>
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
