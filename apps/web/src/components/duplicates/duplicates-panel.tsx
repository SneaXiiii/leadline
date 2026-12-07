"use client";

import type { DuplicateGroup, DuplicateRecord } from "@leadline/core";
import type { MergeField, MergeType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { NativeSelect } from "@leadline/ui/native-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const TYPES: { type: MergeType; label: string }[] = [
  { type: "contact", label: "Contacts" },
  { type: "lead", label: "Leads" },
];

/** The fields a merge compares, per type, with how to read each from a record. */
const FIELDS: Record<
  MergeType,
  { field: MergeField; label: string; value: (r: DuplicateRecord) => string }[]
> = {
  contact: [
    { field: "name", label: "Name", value: (r) => nameOf(r) },
    { field: "email", label: "Email", value: (r) => r.email ?? "" },
    { field: "phone", label: "Phone", value: (r) => r.phone ?? "" },
    { field: "title", label: "Job title", value: (r) => r.title ?? "" },
    { field: "company", label: "Company", value: (r) => r.company ?? "" },
    { field: "timezone", label: "Timezone", value: (r) => r.timezone ?? "" },
  ],
  lead: [
    { field: "name", label: "Name", value: (r) => nameOf(r) },
    { field: "company", label: "Company", value: (r) => r.company ?? "" },
    { field: "email", label: "Email", value: (r) => r.email ?? "" },
    { field: "phone", label: "Phone", value: (r) => r.phone ?? "" },
    { field: "title", label: "Job title", value: (r) => r.title ?? "" },
    { field: "source", label: "Source", value: (r) => r.source ?? "" },
  ],
};

const nameOf = (r: DuplicateRecord) => [r.firstName, r.lastName].filter(Boolean).join(" ");
function describe(r: DuplicateRecord): string {
  const name = nameOf(r);
  const label = name !== "" ? name : (r.company ?? "(no name)");
  return `${label}, added ${r.createdAt.toLocaleDateString("en-GB")}`;
}

/** The duplicate finder (task 4.9): groups of records that share an email or phone. */
export function DuplicatesPanel({ type }: { type: MergeType }) {
  const trpc = useTRPC();
  const groups = useQuery(trpc.duplicates.find.queryOptions({ type }));
  const [merged, setMerged] = useState<{ id: string; type: MergeType } | null>(null);

  return (
    <div className="grid gap-6">
      <nav aria-label="Kind of record" className="flex gap-2">
        {TYPES.map((t) => (
          <Button key={t.type} asChild size="sm" variant={t.type === type ? "default" : "outline"}>
            <Link
              href={`/duplicates?type=${t.type}`}
              aria-current={t.type === type ? "page" : undefined}
            >
              {t.label}
            </Link>
          </Button>
        ))}
      </nav>
      {merged ? (
        <Alert tone="success">
          Merged.{" "}
          <Link href={recordPath(merged.type, merged.id)} className="underline">
            Open the record you kept
          </Link>
        </Alert>
      ) : null}
      {groups.error ? <Alert tone="error">{groups.error.message}</Alert> : null}
      {groups.data ? (
        groups.data.length ? (
          <ul className="grid gap-4" data-testid="duplicate-groups">
            {groups.data.map((group) => (
              <li key={group.records.map((r) => r.id).join(":")}>
                <MergeGroup
                  type={type}
                  group={group}
                  onMerged={(id) => {
                    setMerged({ id, type });
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No duplicates: no two {type === "lead" ? "leads" : "contacts"} share an email or a phone
            number.
          </p>
        )
      ) : (
        <LoadingLines />
      )}
    </div>
  );
}

/** One group: which record to keep, which to merge into it, and which values to take. */
function MergeGroup({
  type,
  group,
  onMerged,
}: {
  type: MergeType;
  group: DuplicateGroup;
  onMerged: (keptId: string) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const [first, second] = group.records;
  const [keepId, setKeepId] = useState(first?.id ?? "");
  const [mergeId, setMergeId] = useState(second?.id ?? "");
  const [choices, setChoices] = useState<Partial<Record<MergeField, "keep" | "take">>>({});
  const [error, setError] = useState<string>();
  const merge = useMutation(
    trpc.duplicates.merge.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: trpc.duplicates.find.pathKey() });
        onMerged(result.keptId);
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const kept = group.records.find((r) => r.id === keepId);
  const other = group.records.find((r) => r.id === mergeId && r.id !== keepId);
  const fields = FIELDS[type];
  // A field is taken from the other record when chosen, or by default when the kept one is blank.
  const takes = (f: (typeof fields)[number]) => {
    if (!kept || !other) return false;
    const mine = f.value(kept);
    const theirs = f.value(other);
    if (!theirs || mine === theirs) return false;
    return (choices[f.field] ?? (mine ? "keep" : "take")) === "take";
  };

  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-4 rounded-xl border p-4">
      <h2 id={`${id}-title`} className="font-semibold">
        {group.reason}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <label htmlFor={`${id}-keep`} className="text-sm font-medium">
            Keep
          </label>
          <NativeSelect
            id={`${id}-keep`}
            value={keepId}
            onChange={(e) => {
              const next = e.target.value;
              setKeepId(next);
              if (next === mergeId) setMergeId(group.records.find((r) => r.id !== next)?.id ?? "");
              setChoices({});
            }}
          >
            {group.records.map((r) => (
              <option key={r.id} value={r.id}>
                {describe(r)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-2">
          <label htmlFor={`${id}-merge`} className="text-sm font-medium">
            Merge into it, then archive
          </label>
          <NativeSelect
            id={`${id}-merge`}
            value={mergeId}
            onChange={(e) => {
              setMergeId(e.target.value);
              setChoices({});
            }}
          >
            {group.records
              .filter((r) => r.id !== keepId)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {describe(r)}
                </option>
              ))}
          </NativeSelect>
        </div>
      </div>

      {kept && other ? (
        <div className="grid gap-3">
          {fields.map((f) => {
            const mine = f.value(kept);
            const theirs = f.value(other);
            if (!mine && !theirs) return null;
            if (!theirs || mine === theirs) {
              return (
                <p key={f.field} className="text-sm">
                  <span className="font-medium">{f.label}:</span> {mine}
                </p>
              );
            }
            const take = takes(f);
            return (
              <fieldset key={f.field} className="grid gap-1">
                <legend className="text-sm font-medium">{f.label}</legend>
                {(
                  [
                    ["keep", mine || "(blank)"],
                    ["take", theirs],
                  ] as const
                ).map(([choice, value]) => (
                  <label key={choice} className="flex items-center gap-2 text-sm break-all">
                    <input
                      type="radio"
                      name={`${id}-${f.field}`}
                      checked={(choice === "take") === take}
                      onChange={() => {
                        setChoices((current) => ({ ...current, [f.field]: choice }));
                      }}
                    />
                    {value}
                  </label>
                ))}
              </fieldset>
            );
          })}
          <p className="text-sm text-muted-foreground">
            Its tasks{type === "contact" ? ", deals, cases and consents" : ""} move to the one you
            keep, and its timeline shows there too.
          </p>
        </div>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button
          disabled={!kept || !other || merge.isPending}
          onClick={() => {
            setError(undefined);
            merge.mutate({
              type,
              keepId,
              mergeId,
              take: fields.filter((f) => takes(f)).map((f) => f.field),
            });
          }}
        >
          {merge.isPending ? "Merging…" : "Merge"}
        </Button>
      </div>
    </section>
  );
}
