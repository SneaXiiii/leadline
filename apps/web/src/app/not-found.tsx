import { Button } from "@leadline/ui/button";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found · Leadline" };

/** An address that isn't part of Leadline at all. Shown signed in or not, so no app shell. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 px-4 py-12 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">
        There&apos;s no page at this address. Check the link, or start again from the dashboard.
      </p>
      <div className="flex justify-center">
        <Button asChild>
          <Link href="/">Go to Leadline</Link>
        </Button>
      </div>
    </main>
  );
}
