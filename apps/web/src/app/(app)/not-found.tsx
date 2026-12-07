import { Button } from "@leadline/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { SearchForm } from "@/components/search/search-form.tsx";

export const metadata: Metadata = { title: "Not found · Leadline" };

/**
 * A record that isn't there for this person (deleted, merged into another, or someone else's),
 * or a mistyped address inside the app. The app shell stays around it.
 */
export default function AppNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 py-12 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that</h1>
      <p className="text-muted-foreground">
        It may have been deleted or merged into another record, or it isn&apos;t one you can see.
        Search for it, or go back to the dashboard.
      </p>
      <SearchForm label="Search for it" />
      <div className="flex justify-center">
        <Button asChild variant="outline">
          <Link href="/">Go to the dashboard</Link>
        </Button>
      </div>
    </main>
  );
}
