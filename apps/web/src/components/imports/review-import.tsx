"use client";

import type { ImportRowView, ImportSummary } from "@leadline/core";
import type { ImportAssignment, ImportRowAction } from "@leadline/core/schemas";
import { NativeSelect } from "@leadline/ui/native-select";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const FILTERS: { action: ImportRowAction | undefined; label: string }[] = [
  { action: undefined, label: "All" },
  { action: "new", label: "New" },
  { action: "update", label: "Updates" },
  { action: "skip", label: "Skipped" },
  { action: "error", label: "Errors" },
];

const RESULT_LABELS: Record<ImportRowAction, string> = {
  new: "New",
  update: "Update",
  skip: "Skip",
  error: "Error",
};

const IN_PROGRESS = new Set<ImportSummary["status"]>(["queued", "running", "undoing"]);

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/**
 * The review step of an import (task 4.7): what each row will do, counted and row by row, before
 * anything is saved. Importing saves the new and updated rows; rows with errors are left out.
 */
export function ReviewImport({ id }: { id: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const summary = useQuery({
    ...trpc.imports.get.queryOptions({ id }),
    // While the job runs (or undo), check on it every second for the progress bar.
    refetchInterval: (query) =>
      query.state.data && IN_PROGRESS.has(query.state.data.status) ? 1000 : false,
  });
  // The job adds (or undo archives) records in the background: once it settles, lists cached
  // before it started are out of date, e.g. "Open the list" would still say "0 leads".
  const status = summary.data?.status;
  const settled = status === "done" || status === "failed" || status === "undone";
  useEffect(() => {
    if (settled) void queryClient.invalidateQueries({ queryKey: trpc.records.pathKey() });
  }, [settled, queryClient, trpc]);
  const run = useMutation(
    trpc.imports.run.mutationOptions({
      onSuccess: async () => {
        setError(undefined);
        await queryClient.invalidateQueries({ queryKey: trpc.imports.pathKey() });
      },
      onError: async (e) => {
        setError(e.message);
        await queryClient.invalidateQueries({ queryKey: trpc.imports.get.pathKey() });
      },
    }),
  );

  if (summary.error) {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Review import</h1>
        <Alert tone="error">{summary.error.message}</Alert>
      </main>
    );
  }
  const sheet = summary.data;
  if (!sheet) return <LoadingLines lines={6} />;
  const list = sheet.target === "contact" ? "/contacts" : "/leads";

  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight break-words">
          Review {sheet.fileName}
        </h1>
        <p className="text-muted-foreground">
          {sheet.status === "ready"
            ? "Nothing is saved until you import. Check what each row will do."
            : null}
          {sheet.status === "uploaded" ? "The rows haven't been checked yet." : null}
        </p>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {sheet.status === "uploaded" ? (
        <p>
          <Link href={`/imports/${id}`} className="underline">
            Choose the columns and check the rows
          </Link>
        </p>
      ) : (
        <>
          <Outcome sheet={sheet} list={list} />
          {sheet.status === "done" || sheet.status === "failed" ? <Undo sheet={sheet} /> : null}
          {sheet.status === "ready" ? (
            <Confirm
              sheet={sheet}
              busy={run.isPending}
              onImport={(assign) => {
                run.mutate({ id, assign });
              }}
            />
          ) : null}
          {/* Remounted when the status changes, so the rows show what actually happened. */}
          <Rows key={sheet.status} sheet={sheet} />
        </>
      )}
    </main>
  );
}

/** What happened, once the import has run (or what's happening). */
function Outcome({ sheet, list }: { sheet: ImportSummary; list: string }) {
  const { counts } = sheet;
  if (sheet.status === "done") {
    return (
      <Alert tone="success">
        Import finished: {counts.new.toLocaleString("en")} added as new,{" "}
        {counts.update.toLocaleString("en")} updated, {counts.skip.toLocaleString("en")} skipped
        {counts.error ? `, ${plural(counts.error, "row")} left out with errors` : ""}.{" "}
        <Link href={list} className="underline">
          Open the list
        </Link>
      </Alert>
    );
  }
  if (sheet.status === "failed") {
    return <Alert tone="error">{sheet.failure ?? "The import stopped part way."}</Alert>;
  }
  if (sheet.status === "running" || sheet.status === "queued") {
    return (
      <div className="grid gap-2" role="status">
        <p className="text-sm" data-testid="import-progress">
          {sheet.status === "queued"
            ? "Starting the import…"
            : `Importing: ${sheet.processedRows.toLocaleString("en")} of ${sheet.totalRows.toLocaleString("en")} rows`}
        </p>
        <progress
          className="h-2 w-full"
          aria-label="Import progress"
          value={sheet.processedRows}
          max={Math.max(sheet.totalRows, 1)}
        />
      </div>
    );
  }
  if (sheet.status === "undoing") return <Alert>Undoing the import…</Alert>;
  if (sheet.status === "undone") return <Alert>This import was undone.</Alert>;
  return null;
}

/** Undo a finished import, after saying what it does. */
function Undo({ sheet }: { sheet: ImportSummary }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const undo = useMutation(
    trpc.imports.undo.mutationOptions({
      onSuccess: async () => {
        setAsking(false);
        await queryClient.invalidateQueries({ queryKey: trpc.imports.pathKey() });
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const { counts } = sheet;
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h2 id={id} className="sr-only">
        Undo
      </h2>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {asking ? (
        <div className="grid gap-3 rounded-xl border p-4">
          <p className="text-sm">
            Undo archives the {plural(counts.new, "record")} this import added and puts back the
            fields it changed in {plural(counts.update, "record")}. A field someone has edited since
            is left as it is.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="destructive"
              disabled={undo.isPending}
              onClick={() => {
                undo.mutate({ id: sheet.id });
              }}
            >
              {undo.isPending ? "Undoing…" : "Yes, undo the import"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setAsking(false);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button
            variant="outline"
            onClick={() => {
              setError(undefined);
              setAsking(true);
            }}
          >
            Undo import
          </Button>
        </div>
      )}
    </section>
  );
}

function Confirm({
  sheet,
  busy,
  onImport,
}: {
  sheet: ImportSummary;
  busy: boolean;
  onImport: (assign: ImportAssignment) => void;
}) {
  const trpc = useTRPC();
  const id = useId();
  const team = useQuery(trpc.members.list.queryOptions());
  const [mode, setMode] = useState<ImportAssignment["mode"]>("me");
  const [person, setPerson] = useState("");
  const [shared, setShared] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();
  const { counts } = sheet;
  const saving = counts.new + counts.update;
  const noun = sheet.target === "contact" ? "contacts" : "leads";
  const confirm = () => {
    if (mode === "person" && !person) {
      setProblem("Choose who gets them.");
      return;
    }
    if (mode === "round_robin" && shared.length === 0) {
      setProblem("Choose the people to share them between.");
      return;
    }
    setProblem(undefined);
    onImport({
      mode,
      userIds: mode === "person" ? [person] : mode === "round_robin" ? shared : [],
    });
  };
  const nameOf = (p: { fullName: string; email: string }) => p.fullName || p.email;
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-xl border p-4">
      <h2 id={id} className="text-lg font-semibold">
        Ready to import
      </h2>
      <p className="text-sm">
        {plural(counts.new, "new row")} and {plural(counts.update, "update")} will be saved;{" "}
        {plural(counts.skip, "row")} will be skipped.
        {counts.error
          ? ` ${plural(counts.error, "row")} with errors will be left out: fix them in the sheet and import it again to add them.`
          : ""}
      </p>
      {counts.new > 0 ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">New {noun} go to</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-assign`}
              checked={mode === "me"}
              onChange={() => {
                setMode("me");
              }}
            />
            Me
          </label>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-assign`}
              checked={mode === "person"}
              onChange={() => {
                setMode("person");
              }}
            />
            One person
          </label>
          {mode === "person" ? (
            <div className="ml-6 grid max-w-xs gap-1">
              <label htmlFor={`${id}-person`} className="text-sm">
                Who
              </label>
              <NativeSelect
                id={`${id}-person`}
                value={person}
                onChange={(e) => {
                  setPerson(e.target.value);
                }}
              >
                <option value="">Choose a person…</option>
                {team.data?.map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {nameOf(p)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-assign`}
              checked={mode === "round_robin"}
              onChange={() => {
                setMode("round_robin");
              }}
            />
            Shared evenly, in turn, between
          </label>
          {mode === "round_robin" ? (
            <div className="ml-6 grid gap-1" role="group" aria-label="People to share between">
              {team.data?.map((p) => (
                <label key={p.userId} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={shared.includes(p.userId)}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setShared((current) =>
                        on ? [...current, p.userId] : current.filter((u) => u !== p.userId),
                      );
                    }}
                  />
                  {nameOf(p)}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || saving === 0} onClick={confirm}>
          {busy ? "Importing…" : `Import ${plural(saving, "row")}`}
        </Button>
        <Button asChild variant="outline">
          <Link href={`/imports/${sheet.id}`}>Back to columns</Link>
        </Button>
      </div>
      {saving === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing to import: every row is skipped or has errors.
        </p>
      ) : null}
    </section>
  );
}

const nameOf = (row: ImportRowView) =>
  [row.values.firstName, row.values.lastName].filter(Boolean).join(" ") ||
  (row.values.companyName ?? "");

/** Every row with what it does, filtered by kind, a page at a time. */
function Rows({ sheet }: { sheet: ImportSummary }) {
  const trpc = useTRPC();
  const id = useId();
  const [action, setAction] = useState<ImportRowAction>();
  const rows = useInfiniteQuery(
    trpc.imports.rows.infiniteQueryOptions(action ? { id: sheet.id, action } : { id: sheet.id }, {
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      refetchOnMount: "always",
    }),
  );
  const shown = rows.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = sheet.counts.new + sheet.counts.update + sheet.counts.skip + sheet.counts.error;
  const countOf = (a: ImportRowAction | undefined) => (a ? sheet.counts[a] : total);

  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h2 id={id} className="text-lg font-semibold">
        Rows
      </h2>
      <div role="group" aria-label="Show rows" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f.label}
            size="sm"
            variant={action === f.action ? "default" : "outline"}
            aria-pressed={action === f.action}
            onClick={() => {
              setAction(f.action);
            }}
          >
            {f.label} <span data-testid={`count-${f.action ?? "all"}`}>{countOf(f.action)}</span>
          </Button>
        ))}
      </div>
      <div
        role="region"
        aria-label="Rows of the sheet"
        // Focusable so keyboard users can scroll the table sideways on a narrow screen.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="overflow-x-auto rounded-xl border focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Rows of the sheet and what each will do</caption>
          <thead className="border-b bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Row
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Result
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Name
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Email
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Phone
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Details
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((row) => (
              <tr key={row.rowNumber}>
                <td className="px-3 py-2 tabular-nums">{row.rowNumber}</td>
                <td className="px-3 py-2">{row.action ? RESULT_LABELS[row.action] : ""}</td>
                <td className="px-3 py-2">{nameOf(row)}</td>
                <td className="px-3 py-2 break-all">{row.values.email ?? ""}</td>
                <td className="px-3 py-2 whitespace-nowrap">{row.values.phone ?? ""}</td>
                <td className="px-3 py-2">
                  {row.errors.length ? (
                    <span className="text-destructive">
                      {row.errors.map((e) => e.message).join(" ")}
                    </span>
                  ) : (
                    (row.note ?? "")
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            {rows.isPending ? "Loading…" : "No rows of this kind."}
          </p>
        ) : null}
      </div>
      {rows.hasNextPage ? (
        <div>
          <Button
            variant="outline"
            disabled={rows.isFetchingNextPage}
            onClick={() => {
              void rows.fetchNextPage();
            }}
          >
            {rows.isFetchingNextPage ? "Loading…" : "Show more rows"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
