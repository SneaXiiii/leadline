import { Button } from "@leadline/ui/button";
import { Input } from "@leadline/ui/input";
import Form from "next/form";

/** A search box that opens /search?q=…; works before the page's JavaScript loads. */
export function SearchForm({ label, defaultValue }: { label: string; defaultValue?: string }) {
  return (
    <Form action="/search" role="search" aria-label={label} className="flex min-w-0 gap-2">
      <Input
        type="search"
        name="q"
        aria-label={label}
        placeholder="Names, emails, notes, transcripts…"
        defaultValue={defaultValue}
        minLength={2}
        maxLength={200}
        required
        className="min-w-0"
      />
      <Button type="submit" variant="outline" size="sm" className="h-9">
        Search
      </Button>
    </Form>
  );
}
