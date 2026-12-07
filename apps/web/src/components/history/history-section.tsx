"use client";

import type { HistoryChange, HistoryEntry } from "@leadline/core";
import type { FieldDefinitionInfo, ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FORM_FIELDS, TYPE_NAMES } from "@/components/record-form/fields.ts";
import { labelOf } from "@/lib/format.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Fields that aren't on the edit form but show up in history. */
const OTHER_LABELS: Record<string, string> = {
  ownerId: "Owner",
  pipelineId: "Pipeline",
  phoneCountry: "Phone country",
  archivedAt: "Archived",
};
/** Fields whose values are ids, shown by name. */
const ID_FIELDS = new Set([
  "accountId",
  "contactId",
  "pipelineId",
  "stageId",
  "statusId",
  "priorityId",
  "ownerId",
]);
/** Fields with fixed choices, shown by their label. */
const CHOICE_FIELDS = new Set(["lifecycleStage", "status"]);

function fieldLabel(type: ListType, defs: readonly FieldDefinitionInfo[], field: string): string {
  if (field.startsWith("customFields.")) {
    const key = field.slice("customFields.".length);
    return defs.find((d) => d.key === key)?.label ?? labelOf(key);
  }
  return (
    FORM_FIELDS[type].find((f) => f.name === field)?.label ??
    OTHER_LABELS[field] ??
    labelOf(field.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase())
  );
}

function valueText(
  field: string,
  value: unknown,
  names: Record<string, string>,
  defs: readonly FieldDefinitionInfo[],
): string {
  if (value === null || value === undefined || value === "") return "(blank)";
  if (ID_FIELDS.has(field) && typeof value === "string") {
    return names[value] ?? "a record you can't see";
  }
  if (field === "amountMinor" && typeof value === "number") {
    return (value / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  if (CHOICE_FIELDS.has(field) && typeof value === "string") return labelOf(value);
  if (field.startsWith("customFields.")) {
    const def = defs.find((d) => `customFields.${d.key}` === field);
    if (def?.type === "boolean") return value === true || value === "true" ? "Yes" : "No";
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : JSON.stringify(value);
}

/** What happened, as a sentence after the person's name. */
function summary(entry: HistoryEntry, noun: string): string {
  switch (entry.verb) {
    case "created":
      return `added this ${noun}`;
    case "updated":
      return "changed";
    case "undone":
      return entry.undidChangeAt
        ? `undid the change from ${when.format(entry.undidChangeAt)}`
        : "undid a change";
    case "assigned":
      return `assigned this ${noun}`;
    case "archived":
      return `archived this ${noun}`;
    case "converted":
      return `converted this ${noun}`;
    default:
      return `${entry.verb.replaceAll("_", " ")} this ${noun}`;
  }
}

/**
 * A record's history on its detail page (task 5.7): who changed which field from what to what,
 * newest first, with Undo on changes that can still be put back.
 */
export function HistorySection({ record }: { record: { type: ListType; id: string } }) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const headingId = useId();
  const [error, setError] = useState<string>();
  const history = useQuery(trpc.history.list.queryOptions(record));
  const defs = useQuery(trpc.fields.list.queryOptions({ type: record.type }));
  const undo = useMutation(
    trpc.history.undo.mutationOptions({
      onSuccess: async () => {
        setError(undefined);
        await queryClient.invalidateQueries({ queryKey: trpc.history.list.pathKey() });
        router.refresh();
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const noun = TYPE_NAMES[record.type].toLowerCase();
  const fieldDefs = defs.data ?? [];

  const changeList = (changes: readonly HistoryChange[]) =>
    changes.length ? (
      <ul className="grid gap-0.5">
        {changes.map((c) => (
          <li key={c.field} className="break-words">
            <span className="font-medium">{fieldLabel(record.type, fieldDefs, c.field)}</span>:{" "}
            {valueText(c.field, c.from, history.data?.names ?? {}, fieldDefs)} →{" "}
            {valueText(c.field, c.to, history.data?.names ?? {}, fieldDefs)}
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-xl border p-4">
      <h2 id={headingId} className="text-lg font-semibold">
        History
      </h2>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {history.isPending ? (
        <LoadingLines />
      ) : !history.data?.entries.length ? (
        <p className="text-sm text-muted-foreground">No changes yet.</p>
      ) : (
        <ol className="grid gap-3 text-sm">
          {history.data.entries.map((entry) => (
            <li key={entry.id} className="grid gap-1 border-b pb-3 last:border-b-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p>
                  <span className="font-medium">{entry.actorName ?? "Someone"}</span>{" "}
                  {summary(entry, noun)}
                  <span className="text-muted-foreground">
                    {" · "}
                    <time dateTime={entry.at.toISOString()}>{when.format(entry.at)}</time>
                  </span>
                </p>
                {entry.undoable ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={undo.isPending}
                    aria-label={`Undo the change from ${when.format(entry.at)}`}
                    onClick={() => {
                      undo.mutate({ auditId: entry.id });
                    }}
                  >
                    Undo
                  </Button>
                ) : entry.undone ? (
                  <span className="text-xs text-muted-foreground">Undone</span>
                ) : null}
              </div>
              {changeList(entry.changes)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
