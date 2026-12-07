"use client";

import type { FieldClash } from "@leadline/core";
import { Button } from "@leadline/ui/button";
import { useEffect, useRef } from "react";
import {
  choiceLabel,
  clashFieldName,
  TYPE_NAMES,
  type FieldSpec,
  type FormValues,
} from "./fields.ts";

type Settings = { key: string; options: { value: string; label: string }[] }[];

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A form value as a person reads it: a choice's label, a linked record's name, "blank". */
function shown(
  field: FieldSpec | undefined,
  value: string,
  settings: Settings,
  recordLabel: string | undefined,
): string {
  if (value === "") return "(blank)";
  switch (field?.kind) {
    case "choice":
      return choiceLabel(value);
    case "setting":
      return (
        settings.find((s) => s.key === field.filter)?.options.find((o) => o.value === value)
          ?.label ?? value
      );
    case "record":
      // Their link's name isn't always known (a record this person can't see).
      return recordLabel !== undefined && recordLabel !== ""
        ? recordLabel
        : `a different ${TYPE_NAMES[field.recordType].toLowerCase()}`;
    case "custom":
      if (field.def.type === "boolean") return value === "true" ? "Yes" : "No";
      return value;
    default:
      return value;
  }
}

/**
 * Shown when a save clashes with someone else's (task 5.4): each field both people changed, with
 * both values and who saved theirs. "Keep mine" saves over theirs; "Take theirs" puts their values
 * in the form and leaves the person's other changes there to save.
 */
export function ConflictPrompt({
  id,
  message,
  clashes,
  fields,
  mine,
  theirs,
  settings,
  recordLabels,
  pending,
  onKeepMine,
  onTakeTheirs,
}: {
  id: string;
  message: string;
  clashes: readonly FieldClash[];
  fields: readonly FieldSpec[];
  mine: FormValues;
  theirs: FormValues;
  settings: Settings;
  /** Names of the linked records the form shows, by field name. */
  recordLabels: Record<string, string>;
  pending: boolean;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Move focus here so keyboard and screen reader users land on the choice they have to make.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby={`${id}-heading`}
      aria-describedby={`${id}-message`}
      className="grid gap-3 rounded-md border border-destructive/50 px-4 py-3 text-sm"
    >
      <h3 id={`${id}-heading`} ref={heading} tabIndex={-1} className="font-medium outline-none">
        Someone else changed this while you were editing
      </h3>
      <p id={`${id}-message`} role="alert">
        {message}
      </p>
      <dl className="grid gap-3">
        {clashes.map((clash) => {
          const name = clashFieldName(clash.field);
          const field = fields.find((f) => f.name === name);
          return (
            <div key={clash.field} className="grid gap-1">
              <dt className="font-medium">{field?.label ?? name}</dt>
              <dd className="grid gap-0.5 sm:grid-cols-2 sm:gap-3">
                <span>
                  <span className="text-muted-foreground">Yours: </span>
                  {shown(field, mine[name] ?? "", settings, recordLabels[name])}
                </span>
                <span>
                  <span className="text-muted-foreground">Theirs: </span>
                  {shown(field, theirs[name] ?? "", settings, undefined)}
                  {clash.changedBy || clash.changedAt ? (
                    <span className="text-muted-foreground">
                      {" "}
                      (
                      {[clash.changedBy, clash.changedAt && when.format(new Date(clash.changedAt))]
                        .filter(Boolean)
                        .join(", ")}
                      )
                    </span>
                  ) : null}
                </span>
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={onTakeTheirs}>
          Take theirs
        </Button>
        <Button type="button" disabled={pending} onClick={onKeepMine}>
          {pending ? "Saving…" : "Keep mine"}
        </Button>
      </div>
    </section>
  );
}
