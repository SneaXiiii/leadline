import { findMember, listInvitationsForUser } from "@leadline/core";
import { schema } from "@leadline/db";
import { Button } from "@leadline/ui/button";
import { Card } from "@leadline/ui/card";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db.ts";
import { requireUserId } from "@/lib/session.ts";
import { signOut } from "../(auth)/actions.ts";
import { AcceptForm } from "./accept-form.tsx";
import { needsPassword } from "./needs-password.ts";

export const metadata: Metadata = { title: "Welcome · Leadline" };

/** For signed-in people not yet in a workspace: accept an invitation, or learn how to get one. */
export default async function WelcomePage() {
  const userId = await requireUserId();
  const db = getDb();
  if (await findMember(db, userId)) redirect("/");

  const [invitation] = await listInvitationsForUser(db, userId);
  if (!invitation) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">
          You&apos;re not in a workspace yet
        </h1>
        <p className="text-muted-foreground">
          Ask an admin of your team&apos;s Leadline workspace to invite you, then open the link in
          the invitation email.
        </p>
        <form action={signOut}>
          <Button type="submit" variant="outline">
            Sign out
          </Button>
        </form>
      </main>
    );
  }

  const [profile] = await db
    .select({ fullName: schema.users.fullName })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Join {invitation.workspaceName}</h1>
        <p className="text-muted-foreground">
          You&apos;ve been invited as {invitation.role === "admin" ? "an" : "a"} {invitation.role}.
        </p>
      </div>
      <Card>
        <AcceptForm
          invitationId={invitation.id}
          workspaceName={invitation.workspaceName}
          defaultName={profile?.fullName ?? ""}
          askPassword={await needsPassword()}
        />
      </Card>
    </main>
  );
}
