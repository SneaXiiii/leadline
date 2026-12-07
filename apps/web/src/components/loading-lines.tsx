import { Skeleton } from "@leadline/ui/skeleton";

/** Grey lines where a section's content will be, while it loads (task 6.4). */
export function LoadingLines({ lines = 3 }: { lines?: number }) {
  return (
    <div role="status" className="grid gap-2">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: lines }, (_, n) => (
        <Skeleton key={n} className={n === lines - 1 ? "h-4 w-2/3" : "h-4 w-full"} />
      ))}
    </div>
  );
}
