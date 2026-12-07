"use client";

import type { FieldClash, SavedRecord } from "@leadline/core";
import type { FieldDefinitionInfo, ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { NativeSelect } from "@leadline/ui/native-select";
import { Textarea } from "@leadline/ui/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Controller, useForm, type FieldErrors, type Resolver } from "react-hook-form";
import { useTRPC } from "@/trpc/client.tsx";
import { ConflictPrompt } from "./conflict-prompt.tsx";
import {
  choiceLabel,
  clashFieldName,
  clashFormValues,
  CREATE_SCHEMAS,
  customFieldErrors,
  fieldsFor,
  toMinor,
  toPayload,
  type FieldSpec,
  type FormValues,
} from "./fields.ts";
import { RecordPicker } from "./record-picker.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

/** Checks the whole form with the type's create schema: the same rules the service applies. */
function resolverFor(
  type: ListType,
  fields: FieldSpec[],
  defs: readonly FieldDefinitionInfo[],
): Resolver<FormValues> {
  return (values) => {
    const errors: FieldErrors<FormValues> = {};
    for (const [name, message] of Object.entries(customFieldErrors(defs, values))) {
      errors[name] = { type: "custom", message };
    }
    const money = fields.find((f) => f.kind === "money");
    if (money && Number.isNaN(toMinor(values[money.name] ?? ""))) {
      errors[money.name] = { type: "format", message: "Enter an amount like 250000 or 1,500.50." };
    }
    const result = CREATE_SCHEMAS[type].safeParse(toPayload(type, values, undefined, defs));
    if (!result.success) {
      for (const issue of result.error.issues) {
        const key = typeof issue.path[0] === "string" ? issue.path[0] : "";
        const name = fields.some((f) => f.name === key) ? key : (fields[0]?.name ?? "");
        errors[name] ??= { type: issue.code, message: issue.message };
      }
    }
    return Object.keys(errors).length ? { values: {}, errors } : { values, errors: {} };
  };
}

/**
 * The form for one record type, to create a record or edit one. Validates in the browser with
 * the service's schema, then saves through tRPC; the service checks everything again.
 */
interface RecordFormProps {
  type: ListType;
  mode: "create" | "update";
  defaults?: FormValues;
  /** Names of linked records in `defaults`, by field name. */
  labels?: Record<string, string>;
  /** The record being edited. */
  record?: { id: string; version: number };
  submitLabel: string;
  onSaved: (saved: SavedRecord) => void;
}

type Settings = { key: string; options: { value: string; label: string }[] }[];

interface Conflict {
  message: string;
  clashes: FieldClash[];
}

/** The clash list a refused save carries (task 5.3), if this error is one. */
function conflictOf(e: { message: string; data?: unknown }): Conflict | undefined {
  const data = e.data as { conflict?: { clashes?: unknown } | null } | undefined;
  const clashes = data?.conflict?.clashes;
  return Array.isArray(clashes) && clashes.length
    ? { message: e.message, clashes: clashes as FieldClash[] }
    : undefined;
}

export function RecordForm(props: RecordFormProps) {
  const trpc = useTRPC();
  const { type, mode } = props;
  // The workspace's custom fields, and the choices for stages, statuses and priorities. The
  // form starts once they're here, so selects can show the current values.
  const defs = useQuery(trpc.fields.list.queryOptions({ type }));
  const needsSettings = fieldsFor(type, mode).some((f) => f.kind === "setting");
  const settings = useQuery({
    ...trpc.records.listOptions.queryOptions({ type }),
    enabled: needsSettings,
  });
  if (defs.isPending || (needsSettings && settings.isPending)) {
    return <LoadingLines lines={5} />;
  }
  return <FormBody {...props} defs={defs.data ?? []} settings={settings.data?.filters ?? []} />;
}

function FormBody({
  type,
  mode,
  defaults = {},
  labels = {},
  record,
  submitLabel,
  onSaved,
  defs,
  settings,
}: RecordFormProps & { defs: FieldDefinitionInfo[]; settings: Settings }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const formId = useId();
  const fields = fieldsFor(type, mode, defs);
  const [pickerLabels, setPickerLabels] = useState(labels);
  const [error, setError] = useState<string>();
  const [conflict, setConflict] = useState<Conflict>();
  const [notice, setNotice] = useState<string>();
  const initial = Object.fromEntries(fields.map((f) => [f.name, defaults[f.name] ?? ""]));
  // The values the person is editing from: what the record held when the form opened, moved on
  // to someone else's values once they've seen them in a clash (task 5.4).
  const [base, setBase] = useState<FormValues>(initial);
  const form = useForm<FormValues>({
    defaultValues: initial,
    resolver: resolverFor(type, fields, defs),
  });

  const onSuccess = async (saved: SavedRecord) => {
    // Lists and pickers show the new or changed record; its history shows the change.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.records.list.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.history.list.pathKey() }),
    ]);
    onSaved(saved);
  };
  const onError = (e: { message: string; data?: unknown }) => {
    const clash = conflictOf(e);
    if (clash) setConflict(clash);
    else setError(e.message);
  };
  const create = useMutation(trpc.records.create.mutationOptions({ onSuccess, onError }));
  const update = useMutation(trpc.records.update.mutationOptions({ onSuccess, onError }));
  const pending = create.isPending || update.isPending;

  const save = (values: FormValues, from: FormValues) => {
    setError(undefined);
    setConflict(undefined);
    setNotice(undefined);
    if (mode === "create" || !record) {
      create.mutate({ type, data: toPayload(type, values, undefined, defs) });
      return;
    }
    // Send only what changed, so a save never overwrites someone else's edit to another field.
    const changed = new Set(fields.map((f) => f.name).filter((n) => values[n] !== from[n]));
    update.mutate({
      type,
      data: {
        ...toPayload(type, values, changed, defs),
        id: record.id,
        // What those fields held when the person started: a field someone else changed since is
        // refused instead of overwritten; their edits to other fields never clash (task 5.3).
        expected: toPayload(type, from, changed, defs),
      },
    });
  };
  const submit = form.handleSubmit((values) => {
    save(values, base);
  });

  // Task 5.4. Either way, their values become the ones this person has seen, so a later save
  // is checked against them (and a third person's change would still be caught).
  const theirs = conflict ? clashFormValues(type, conflict.clashes) : {};
  const keepMine = () => {
    const seen = { ...base, ...theirs };
    setBase(seen);
    save(form.getValues(), seen);
  };
  const takeTheirs = () => {
    if (!conflict) return;
    setBase((current) => ({ ...current, ...theirs }));
    for (const clash of conflict.clashes) {
      const name = clashFieldName(clash.field);
      form.setValue(name, theirs[name] ?? "", { shouldDirty: true });
      const link = fields.find((f) => f.name === name)?.kind === "record";
      if (link) setPickerLabels((all) => ({ ...all, [name]: clash.theirsLabel ?? "" }));
    }
    const fieldNames = conflict.clashes.map((c) => {
      const name = clashFieldName(c.field);
      return fields.find((f) => f.name === name)?.label ?? name;
    });
    setConflict(undefined);
    setNotice(
      `Their ${fieldNames.join(", ")} ${fieldNames.length === 1 ? "is" : "are"} now in the form. ` +
        "Any other changes you made are still here: save to keep them.",
    );
  };
  const { errors } = form.formState;

  return (
    <form
      noValidate
      aria-describedby={error ? `${formId}-error` : undefined}
      className="grid gap-4"
      onSubmit={(e) => {
        void submit(e);
      }}
    >
      {error ? (
        <div id={`${formId}-error`}>
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      {conflict ? (
        <ConflictPrompt
          id={`${formId}-conflict`}
          message={conflict.message}
          clashes={conflict.clashes}
          fields={fields}
          mine={form.getValues()}
          theirs={theirs}
          settings={settings}
          recordLabels={pickerLabels}
          pending={pending}
          onKeepMine={keepMine}
          onTakeTheirs={takeTheirs}
        />
      ) : null}
      {notice ? <Alert>{notice}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          const id = `${formId}-${field.name}`;
          const message = errors[field.name]?.message;
          const wide = field.kind === "textarea" ? "sm:col-span-2" : "";
          if (field.kind === "record") {
            return (
              <div key={field.name} className={wide}>
                <Controller
                  control={form.control}
                  name={field.name}
                  render={({ field: control }) => (
                    <Field id={id} label={field.label} error={message}>
                      <RecordPicker
                        type={field.recordType}
                        value={control.value}
                        label={pickerLabels[field.name] ?? ""}
                        onChange={(value, label) => {
                          control.onChange(value);
                          setPickerLabels((all) => ({ ...all, [field.name]: label }));
                        }}
                      />
                    </Field>
                  )}
                />
              </div>
            );
          }
          return (
            <div key={field.name} className={wide}>
              <Field id={id} label={field.label} error={message}>
                {control(field, form.register(field.name), settings)}
              </Field>
            </div>
          );
        })}
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || Boolean(conflict)}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

type Registered = ReturnType<ReturnType<typeof useForm<FormValues>>["register"]>;

/** The input for a field; links to records use RecordPicker instead. */
function control(
  field: Exclude<FieldSpec, { kind: "record" }>,
  registered: Registered,
  settings: Settings,
) {
  switch (field.kind) {
    case "textarea":
      return <Textarea rows={4} {...registered} />;
    case "choice":
      return (
        <NativeSelect {...registered}>
          <option value="">Choose…</option>
          {field.choices.map((choice) => (
            <option key={choice} value={choice}>
              {choiceLabel(choice)}
            </option>
          ))}
        </NativeSelect>
      );
    case "setting":
      return (
        <NativeSelect {...registered}>
          <option value="">Default</option>
          {(settings.find((s) => s.key === field.filter)?.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      );
    case "custom":
      return customControl(field.def, registered);
    case "date":
      return <Input type="date" {...registered} />;
    case "money":
      return <Input inputMode="decimal" autoComplete="off" {...registered} />;
    case "currency":
      return <Input autoComplete="off" placeholder="PKR" maxLength={3} {...registered} />;
    default:
      return (
        <Input
          type={field.kind}
          autoComplete={field.autoComplete}
          aria-required={field.required}
          {...registered}
        />
      );
  }
}

function customControl(def: FieldDefinitionInfo, registered: Registered) {
  switch (def.type) {
    case "picklist":
      return (
        <NativeSelect aria-required={def.required} {...registered}>
          <option value="">Choose…</option>
          {def.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </NativeSelect>
      );
    case "boolean":
      return (
        <NativeSelect aria-required={def.required} {...registered}>
          <option value="">Choose…</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </NativeSelect>
      );
    case "date":
      return <Input type="date" aria-required={def.required} {...registered} />;
    case "number":
      return <Input inputMode="decimal" aria-required={def.required} {...registered} />;
    case "text":
      return <Input aria-required={def.required} {...registered} />;
  }
}
