import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDb } from "@/db";
import { ROLE_LABELS } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { AcceptInviteForm, CreateWorkspaceForm } from "@/modules/workspaces/forms";
import { pendingInvitesFor } from "@/modules/workspaces/service";

export const metadata: Metadata = { title: "Welcome · Leadline" };

/** Where a signed-in user without a workspace lands: join one they were invited to, or start one. */
export default function WelcomePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to Leadline</h1>
        <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
          <JoinOrCreate />
        </Suspense>
      </div>
    </main>
  );
}

async function JoinOrCreate() {
  const user = await requireUser();
  if (user.membership) redirect("/");
  const invites = await pendingInvitesFor(getDb(), user);

  return (
    <>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        You&apos;re signed in as {user.email}, but not in a workspace yet.
      </p>
      {invites.length > 0 && (
        <section aria-labelledby="invites-heading" className="mt-8">
          <h2 id="invites-heading" className="text-sm font-semibold">
            You&apos;ve been invited
          </h2>
          <ul className="mt-3 flex flex-col gap-3">
            {invites.map((invite) => (
              <li
                key={invite.id}
                className="flex items-center justify-between gap-4 rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
              >
                <span className="text-sm">
                  <strong>{invite.workspaceName}</strong> as {ROLE_LABELS[invite.role]}
                </span>
                <AcceptInviteForm inviteId={invite.id} workspaceName={invite.workspaceName} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="create-heading" className="mt-8">
        <h2 id="create-heading" className="text-sm font-semibold">
          {invites.length > 0 ? "Or start a new workspace" : "Start a workspace"}
        </h2>
        <p className="mt-1 mb-3 text-xs text-zinc-500">
          You&apos;ll be its admin and can invite your team.
        </p>
        <CreateWorkspaceForm />
      </section>
    </>
  );
}
