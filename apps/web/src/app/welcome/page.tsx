import { Button } from "@leadline/ui/button";
import type { Metadata } from "next";
import { requireUserId } from "@/lib/session.ts";
import { signOut } from "../(auth)/actions.ts";

export const metadata: Metadata = { title: "Welcome · Leadline" };

/** For signed-in people who don't belong to a workspace yet. */
export default async function WelcomePage() {
  await requireUserId();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">You&apos;re not in a workspace yet</h1>
      <p className="text-muted-foreground">
        Ask an admin of your team&apos;s Leadline workspace to invite you, then open the link in the
        invitation email.
      </p>
      <form action={signOut}>
        <Button type="submit" variant="outline">
          Sign out
        </Button>
      </form>
    </main>
  );
}
