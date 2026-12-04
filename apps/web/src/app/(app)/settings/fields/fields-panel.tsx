"use client";

import type { FieldDefinitionView } from "@leadline/core";
import {
  FIELD_TYPE_LABELS,
  FIELD_TYPES,
  fieldDefinitionCreate,
  LIST_TYPES,
  type FieldType,
  type ListType,
} from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@leadline/ui/dialog";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { NativeSelect } from "@leadline/ui/native-select";
import { Textarea } from "@leadline/ui/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { LIST_DEFINITIONS } from "@/components/record-list/definitions.ts";
import { useTRPC } from "@/trpc/client.tsx";

/** One choice per line -> the list of choices. */
const choicesFrom = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export function FieldsPanel({ isAdmin }: { isAdmin: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const typeId = useId();
  const [type, setType] = useState<ListType>("contact");
  const [editing, setEditing] = useState<FieldDefinitionView | null>(null);
  const [retiring, setRetiring] = useState<FieldDefinitionView | null>(null);
  const [error, setError] = useState<string>();
  const fields = useQuery(trpc.fields.list.queryOptions({ type }));
  // Forms and lists read the same query, so they pick up a change at once.
  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.fields.list.pathKey() });
  const archive = useMutation(
    trpc.fields.archive.mutationOptions({
      onSuccess: async () => {
        setRetiring(null);
        await refresh();
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const noun = LIST_DEFINITIONS[type].noun[1];

  return (
    <div className="grid gap-8">
      <div className="grid w-full gap-2 sm:w-64">
        <label htmlFor={typeId} className="text-sm font-medium">
          Fields for
        </label>
        <NativeSelect
          id={typeId}
          value={type}
          onChange={(e) => {
            setType(e.target.value as ListType);
          }}
        >
          {LIST_TYPES.map((t) => (
            <option key={t} value={t}>
              {LIST_DEFINITIONS[t].title}
            </option>
          ))}
        </NativeSelect>
      </div>

      <section aria-labelledby="fields-heading" className="grid gap-3">
        <h2 id="fields-heading" className="text-lg font-semibold">
          {LIST_DEFINITIONS[type].title}: custom fields
        </h2>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {fields.data?.length ? (
          <ul className="grid divide-y rounded-xl border">
            {fields.data.map((field) => (
              <li key={field.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-medium break-words">
                    {field.label}
                    {field.required ? (
                      <span className="ml-2 text-xs text-muted-foreground">required</span>
                    ) : null}
                  </span>
                  <span className="text-sm break-words text-muted-foreground">
                    {FIELD_TYPE_LABELS[field.type]}
                    {field.options.length ? `: ${field.options.join(", ")}` : ""}
                  </span>
                </div>
                {isAdmin ? (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${field.label}`}
                      onClick={() => {
                        setEditing(field);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`Remove ${field.label}`}
                      onClick={() => {
                        setError(undefined);
                        setRetiring(field);
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {fields.isPending ? "Loading…" : `No custom fields for ${noun} yet.`}
          </p>
        )}
      </section>

      {isAdmin ? (
        <AddField key={type} type={type} onAdded={refresh} />
      ) : (
        <p className="text-sm text-muted-foreground">Only admins can add or change fields.</p>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit field</DialogTitle>
            <DialogDescription>
              The field&apos;s type can&apos;t change; values already saved keep their place.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <EditField
              field={editing}
              onSaved={async () => {
                setEditing(null);
                await refresh();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={retiring !== null}
        onOpenChange={(open) => {
          if (!open) setRetiring(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {retiring?.label}?</DialogTitle>
            <DialogDescription>
              It leaves forms, lists and filters. Values already saved on records are kept.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setRetiring(null);
              }}
            >
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={archive.isPending}
              onClick={() => {
                if (retiring) archive.mutate({ id: retiring.id });
              }}
            >
              Remove field
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddField({ type, onAdded }: { type: ListType; onAdded: () => Promise<unknown> }) {
  const trpc = useTRPC();
  const id = useId();
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<FieldType>("text");
  const [choices, setChoices] = useState("");
  const [required, setRequired] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string }>();
  const create = useMutation(
    trpc.fields.create.mutationOptions({
      onSuccess: async (field) => {
        setStatus({ tone: "success", text: `Added ${field.label}.` });
        setLabel("");
        setChoices("");
        setRequired(false);
        await onAdded();
      },
      onError: (e) => {
        setStatus({ tone: "error", text: e.message });
      },
    }),
  );

  return (
    <section aria-labelledby={`${id}-heading`} className="grid gap-4">
      <h2 id={`${id}-heading`} className="text-lg font-semibold">
        Add a field
      </h2>
      {status ? <Alert tone={status.tone}>{status.text}</Alert> : null}
      <form
        noValidate
        className="grid gap-4 sm:max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          setStatus(undefined);
          const parsed = fieldDefinitionCreate.safeParse({
            recordType: type,
            label,
            type: fieldType,
            options: fieldType === "picklist" ? choicesFrom(choices) : [],
            required,
          });
          if (!parsed.success) {
            setErrors(
              Object.fromEntries(
                parsed.error.issues.map((i) => [String(i.path[0] ?? "label"), i.message]),
              ),
            );
            return;
          }
          setErrors({});
          create.mutate(parsed.data);
        }}
      >
        <Field id={`${id}-label`} label="Name" error={errors.label}>
          <Input
            value={label}
            autoComplete="off"
            onChange={(e) => {
              setLabel(e.target.value);
            }}
          />
        </Field>
        <Field id={`${id}-type`} label="Type" error={errors.type}>
          <NativeSelect
            value={fieldType}
            onChange={(e) => {
              setFieldType(e.target.value as FieldType);
            }}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {fieldType === "picklist" ? (
          <Field id={`${id}-choices`} label="Choices" hint="One per line." error={errors.options}>
            <Textarea
              rows={4}
              value={choices}
              onChange={(e) => {
                setChoices(e.target.value);
              }}
            />
          </Field>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => {
              setRequired(e.target.checked);
            }}
          />
          Required: every record needs a value
        </label>
        <div>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Adding…" : "Add field"}
          </Button>
        </div>
      </form>
    </section>
  );
}

function EditField({
  field,
  onSaved,
}: {
  field: FieldDefinitionView;
  onSaved: () => Promise<unknown>;
}) {
  const trpc = useTRPC();
  const id = useId();
  const [label, setLabel] = useState(field.label);
  const [choices, setChoices] = useState(field.options.join("\n"));
  const [required, setRequired] = useState(field.required);
  const [error, setError] = useState<string>();
  const update = useMutation(
    trpc.fields.update.mutationOptions({
      onSuccess: onSaved,
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        update.mutate({
          id: field.id,
          version: field.version,
          label,
          required,
          ...(field.type === "picklist" ? { options: choicesFrom(choices) } : {}),
        });
      }}
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field id={`${id}-label`} label="Name">
        <Input
          value={label}
          autoComplete="off"
          onChange={(e) => {
            setLabel(e.target.value);
          }}
        />
      </Field>
      {field.type === "picklist" ? (
        <Field id={`${id}-choices`} label="Choices" hint="One per line.">
          <Textarea
            rows={5}
            value={choices}
            onChange={(e) => {
              setChoices(e.target.value);
            }}
          />
        </Field>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={required}
          onChange={(e) => {
            setRequired(e.target.checked);
          }}
        />
        Required: every record needs a value
      </label>
      <div className="flex justify-end">
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? "Saving…" : "Save field"}
        </Button>
      </div>
    </form>
  );
}
