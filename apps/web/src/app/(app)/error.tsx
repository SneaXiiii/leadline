"use client";

import { Button } from "@leadline/ui/button";
import Link from "next/link";

/**
 * Something on a page broke. The header stays, so people can go elsewhere; the reference
 * (Next's digest) matches the full error in the server log without showing its details here.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : null;
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 py-12 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">
        This page couldn&apos;t load. Nothing you saved before this was lost. Try again, and if it
        keeps happening, tell whoever runs Leadline for your team
        {digest ? " and give them the reference below" : ""}.
      </p>
      {digest ? (
        <p className="text-sm text-muted-foreground">
          Reference: <code className="font-mono">{digest}</code>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          onClick={() => {
            retry();
          }}
        >
          Try again
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Go to the dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
