import type { Metadata } from "next";
import { SearchForm } from "@/components/search/search-form.tsx";
import { SearchResults } from "@/components/search/search-results.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Search · Leadline" };

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  await requireMember();
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim();
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
      <SearchForm label="Search again" defaultValue={q} />
      {q.length >= 2 ? (
        <SearchResults key={q} q={q} />
      ) : (
        <p className="text-muted-foreground">
          Type at least 2 characters: a name, an email, or a word from a note or call transcript.
        </p>
      )}
    </main>
  );
}
