import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/db";
import { hasRole, ROLE_LABELS } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { InviteForm, RemoveMemberButton, RevokeInviteButton } from "@/modules/workspaces/forms";
import { listTeam } from "@/modules/workspaces/service";

export const metadata: Metadata = { title: "Team · Leadline" };

export default function TeamPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 p-6">
      <Link href="/" className="text-sm text-zinc-500 hover:underline">
        ← Back
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Team</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Team />
      </Suspense>
    </main>
  );
}

async function Team() {
  const user = await requireUser();
  if (!hasRole(user, "admin")) {
    return (
      <p role="alert" className="mt-6 text-sm text-zinc-600 dark:text-zinc-400">
        You don&apos;t have access to this page. Only workspace admins can manage the team.
      </p>
    );
  }
  const { members, invites } = await listTeam(getDb(), user);
  const rowClass =
    "flex items-center justify-between gap-4 border-b border-zinc-200 py-3 dark:border-zinc-800";

  return (
    <>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Everyone in {user.membership.workspaceName}.
      </p>

      <section aria-labelledby="invite-heading" className="mt-8">
        <h2 id="invite-heading" className="mb-3 text-sm font-semibold">
          Invite a teammate
        </h2>
        <InviteForm />
        <p className="mt-2 text-xs text-zinc-500">
          They join by signing in with this email address. No email is sent yet, so let them know.
        </p>
      </section>

      {invites.length > 0 && (
        <section aria-labelledby="pending-heading" className="mt-8">
          <h2 id="pending-heading" className="text-sm font-semibold">
            Pending invites
          </h2>
          <ul>
            {invites.map((invite) => (
              <li key={invite.id} className={rowClass}>
                <span className="text-sm">
                  {invite.email}
                  <span className="ml-2 text-xs text-zinc-500">{ROLE_LABELS[invite.role]}</span>
                </span>
                <RevokeInviteButton inviteId={invite.id} email={invite.email} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="members-heading" className="mt-8">
        <h2 id="members-heading" className="text-sm font-semibold">
          Members
        </h2>
        <ul>
          {members.map((member) => (
            <li key={member.userId} className={rowClass}>
              <span className="text-sm">
                {member.name ?? member.email}
                <span className="ml-2 text-xs text-zinc-500">{ROLE_LABELS[member.role]}</span>
                <span className="block text-xs text-zinc-500">{member.email}</span>
              </span>
              {member.userId !== user.id && (
                <RemoveMemberButton userId={member.userId} name={member.name ?? member.email} />
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
