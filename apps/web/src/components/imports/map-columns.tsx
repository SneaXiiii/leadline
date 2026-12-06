"use client";

import type { ImportSummary, MappingSuggestion } from "@leadline/core";
import type { ImportTarget } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { NativeSelect } from "@leadline/ui/native-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

const TARGETS: { value: ImportTarget; label: string }[] = [
  { value: "lead", label: "Leads" },
  { value: "contact", label: "Contacts" },
];

const FROM_NOTES: Record<MappingSuggestion["from"], string> = {
  "this-import": "This is the mapping you chose for this import.",
  saved: "Using the mapping you saved for a sheet with these columns.",
  guess: "Columns were matched by their names. Check each one before saving.",
};

/**
 * The mapping step of an import (task 4.5): the tab (for a workbook), what the rows become, and
 * which field each column goes into. Saving remembers the mapping for sheets with these columns,
 * checks the rows, and opens the review (task 4.7).
 */
export function MapColumns({ id }: { id: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<ImportTarget>();
  const [error, setError] = useState<string>();
  const summary = useQuery(trpc.imports.get.queryOptions({ id }));
  const suggestion = useQuery({
    ...trpc.imports.suggestMapping.queryOptions(target ? { id, target } : { id }),
    enabled: summary.isSuccess,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.imports.get.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.imports.suggestMapping.pathKey() }),
    ]);
  const chooseTab = useMutation(
    trpc.imports.chooseTab.mutationOptions({
      onSuccess: async () => {
        setError(undefined);
        setTarget(undefined);
        await refresh();
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );

  if (summary.error) {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <Alert tone="error">{summary.error.message}</Alert>
      </main>
    );
  }
  const sheet = summary.data;
  if (sheet && sheet.status !== "uploaded" && sheet.status !== "ready") {
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight break-words">
          Import {sheet.fileName}
        </h1>
        <p>
          This import has already run, so its columns can&apos;t change.{" "}
          <Link href={`/imports/${id}/review`} className="underline">
            See what it did
          </Link>
          .
        </p>
      </main>
    );
  }
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight break-words">
          Import {sheet ? sheet.fileName : "…"}
        </h1>
        {sheet ? (
          <p className="text-muted-foreground" data-testid="import-rows">
            {sheet.totalRows.toLocaleString("en")} {sheet.totalRows === 1 ? "row" : "rows"}
            {sheet.tab ? ` in the "${sheet.tab}" tab` : ""}. Choose where each column goes.
          </p>
        ) : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {sheet && sheet.tabs.length > 1 ? (
        <TabPicker
          sheet={sheet}
          busy={chooseTab.isPending}
          onChoose={(tab) => {
            chooseTab.mutate({ id, tab });
          }}
        />
      ) : null}
      {sheet && suggestion.data ? (
        <MappingForm
          // A new tab, target or saved mapping starts the form again from the suggestion.
          key={`${String(sheet.version)}:${suggestion.data.target}:${suggestion.data.from}`}
          sheet={sheet}
          suggestion={suggestion.data}
          onTarget={setTarget}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {suggestion.error ? suggestion.error.message : "Loading…"}
        </p>
      )}
    </main>
  );
}

function TabPicker({
  sheet,
  busy,
  onChoose,
}: {
  sheet: ImportSummary;
  busy: boolean;
  onChoose: (tab: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid w-full gap-2 sm:w-72">
      <label htmlFor={id} className="text-sm font-medium">
        Tab
      </label>
      <NativeSelect
        id={id}
        value={sheet.tab ?? ""}
        disabled={busy}
        onChange={(e) => {
          onChoose(e.target.value);
        }}
      >
        {sheet.tabs.map((tab) => (
          <option key={tab} value={tab}>
            {tab}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

function MappingForm({
  sheet,
  suggestion,
  onTarget,
}: {
  sheet: ImportSummary;
  suggestion: MappingSuggestion;
  onTarget: (target: ImportTarget) => void;
}) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = useId();
  const [mapping, setMapping] = useState<Record<string, string>>(suggestion.mapping);
  const [error, setError] = useState<string>();
  const save = useMutation(trpc.imports.saveMapping.mutationOptions());
  const check = useMutation(trpc.imports.check.mutationOptions());
  const busy = save.isPending || check.isPending;
  /** Saves the mapping, checks every row against what's there, then shows the review. */
  const saveAndCheck = async () => {
    setError(undefined);
    try {
      await save.mutateAsync({ id: sheet.id, target: suggestion.target, mapping });
      await check.mutateAsync({ id: sheet.id });
      await queryClient.invalidateQueries({ queryKey: trpc.imports.pathKey() });
      router.push(`/imports/${sheet.id}/review`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  };
  const standard = suggestion.fields.filter((f) => f.group === "standard");
  const custom = suggestion.fields.filter((f) => f.group === "custom");

  return (
    <form
      className="grid gap-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void saveAndCheck();
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Import the rows as</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {TARGETS.map((t) => (
            <label key={t.value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-target`}
                checked={suggestion.target === t.value}
                onChange={() => {
                  onTarget(t.value);
                }}
              />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>

      <section aria-labelledby={`${id}-columns`} className="grid gap-3">
        <h2 id={`${id}-columns`} className="text-lg font-semibold">
          Columns
        </h2>
        <p className="text-sm text-muted-foreground" data-testid="mapping-from">
          {FROM_NOTES[suggestion.from]}
        </p>
        <ul className="grid divide-y rounded-xl border">
          {sheet.headers.map((header, column) => {
            const selectId = `${id}-col-${String(column)}`;
            const examples = sheet.sample
              .map((row) => row[column] ?? "")
              .filter(Boolean)
              .join(" · ");
            return (
              <li
                key={header}
                className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center"
              >
                <div className="grid min-w-0 gap-0.5">
                  <label htmlFor={selectId} className="font-medium break-words">
                    {header}
                  </label>
                  <p id={`${selectId}-examples`} className="truncate text-sm text-muted-foreground">
                    {examples ? `e.g. ${examples}` : "Empty in the first rows"}
                  </p>
                </div>
                <NativeSelect
                  id={selectId}
                  aria-describedby={`${selectId}-examples`}
                  value={mapping[header] ?? ""}
                  onChange={(e) => {
                    const key = e.target.value;
                    setMapping((current) => {
                      const rest = Object.entries(current).filter(([h]) => h !== header);
                      return Object.fromEntries(key ? [...rest, [header, key]] : rest);
                    });
                  }}
                >
                  <option value="">Don't import</option>
                  <optgroup label="Fields">
                    {standard.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                  {custom.length ? (
                    <optgroup label="Custom fields">
                      {custom.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </NativeSelect>
              </li>
            );
          })}
        </ul>
      </section>

      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Checking the rows…" : "Save and check rows"}
        </Button>
      </div>
    </form>
  );
}
