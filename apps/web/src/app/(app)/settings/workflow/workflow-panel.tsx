"use client";

import type { SettingItem } from "@leadline/core";
import { STAGE_KINDS, STATUS_KINDS, type SettingList } from "@leadline/core/schemas";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { labelOf } from "@/lib/format.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const NOUN: Record<SettingList, string> = {
  stage: "stage",
  case_status: "status",
  case_priority: "priority",
};
type StageKind = (typeof STAGE_KINDS)[number];
type StatusKind = (typeof STATUS_KINDS)[number];

const KINDS: Record<SettingList, readonly string[]> = {
  stage: STAGE_KINDS,
  case_status: STATUS_KINDS,
  case_priority: [],
};

/** Refreshes everything that shows these lists: this page, record forms and list filters. */
function useRefresh() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.settings.workflow.queryKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.records.listOptions.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.records.list.pathKey() }),
    ]);
  };
}

export function WorkflowPanel({ isAdmin }: { isAdmin: boolean }) {
  const trpc = useTRPC();
  const workflow = useQuery(trpc.settings.workflow.queryOptions());
  if (workflow.isPending) return <LoadingLines lines={6} />;
  if (workflow.isError) return <Alert tone="error">{workflow.error.message}</Alert>;
  const { pipelines, caseStatuses, casePriorities } = workflow.data;
  return (
    <div className="grid gap-10">
      <section aria-labelledby="pipelines-heading" className="grid gap-6">
        <h2 id="pipelines-heading" className="text-xl font-semibold">
          Deal pipelines
        </h2>
        {pipelines.map((pipeline) => (
          <PipelineBlock
            key={pipeline.id}
            pipeline={pipeline}
            isAdmin={isAdmin}
            canRemove={pipelines.length > 1}
          />
        ))}
        {isAdmin ? <AddPipeline /> : null}
      </section>
      <section aria-labelledby="cases-heading" className="grid gap-6">
        <h2 id="cases-heading" className="text-xl font-semibold">
          Cases
        </h2>
        <SettingsList
          title="Case statuses"
          list="case_status"
          items={caseStatuses}
          isAdmin={isAdmin}
        />
        <SettingsList
          title="Case priorities"
          list="case_priority"
          items={casePriorities}
          isAdmin={isAdmin}
        />
      </section>
      {isAdmin ? null : (
        <p className="text-sm text-muted-foreground">Only admins can change these.</p>
      )}
    </div>
  );
}

function PipelineBlock({
  pipeline,
  isAdmin,
  canRemove,
}: {
  pipeline: { id: string; name: string; stages: SettingItem[] };
  isAdmin: boolean;
  canRemove: boolean;
}) {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const id = useId();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(pipeline.name);
  const [error, setError] = useState<string>();
  const onError = (e: { message: string }) => {
    setError(e.message);
  };
  const rename = useMutation(
    trpc.settings.renamePipeline.mutationOptions({
      onSuccess: async () => {
        setRenaming(false);
        await refresh();
      },
      onError,
    }),
  );
  const archive = useMutation(
    trpc.settings.archivePipeline.mutationOptions({ onSuccess: refresh, onError }),
  );
  return (
    <div className="grid gap-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <SettingsList
        title={`${pipeline.name} pipeline`}
        list="stage"
        pipelineId={pipeline.id}
        items={pipeline.stages}
        isAdmin={isAdmin}
        actions={
          isAdmin ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setError(undefined);
                  setName(pipeline.name);
                  setRenaming(true);
                }}
              >
                Rename pipeline
              </Button>
              {canRemove ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={archive.isPending}
                  onClick={() => {
                    setError(undefined);
                    archive.mutate({ id: pipeline.id });
                  }}
                >
                  Remove pipeline
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename pipeline</DialogTitle>
            <DialogDescription>Deals stay where they are.</DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              rename.mutate({ id: pipeline.id, name });
            }}
          >
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Field id={`${id}-name`} label="Name">
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" disabled={rename.isPending}>
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** One editable list: a pipeline's stages, the case statuses, or the case priorities. */
function SettingsList({
  title,
  list,
  pipelineId,
  items,
  isAdmin,
  actions,
}: {
  title: string;
  list: SettingList;
  pipelineId?: string;
  items: SettingItem[];
  isAdmin: boolean;
  actions?: React.ReactNode;
}) {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const headingId = useId();
  const [editing, setEditing] = useState<SettingItem | null>(null);
  const [error, setError] = useState<string>();
  const onError = (e: { message: string }) => {
    setError(e.message);
  };
  const move = useMutation(trpc.settings.move.mutationOptions({ onSuccess: refresh, onError }));
  const archive = useMutation(
    trpc.settings.archive.mutationOptions({ onSuccess: refresh, onError }),
  );
  const add = useMutation(trpc.settings.add.mutationOptions({ onSuccess: refresh }));
  const update = useMutation(trpc.settings.update.mutationOptions());
  const addItem = (v: FormValues) =>
    add.mutateAsync(
      list === "stage"
        ? {
            list,
            pipelineId: pipelineId ?? "",
            name: v.name,
            kind: v.kind as StageKind,
            probability: v.probability,
          }
        : list === "case_status"
          ? { list, name: v.name, kind: v.kind as StatusKind }
          : { list, name: v.name },
    );
  const noun = NOUN[list];
  const busy = move.isPending || archive.isPending;

  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-lg font-semibold">
          {title}
        </h3>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ol className="grid divide-y">
        {items.map((entry, index) => (
          <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <span className="min-w-0 flex-1 break-words">
              <span className="font-medium">{entry.name}</span>
              <span className="ml-2 text-sm text-muted-foreground">
                {[
                  entry.kind && entry.kind !== "open" ? labelOf(entry.kind) : null,
                  entry.probability !== null ? `${String(entry.probability)}%` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {isAdmin ? (
              <span className="flex flex-wrap gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${entry.name} up`}
                  disabled={busy || index === 0}
                  onClick={() => {
                    setError(undefined);
                    move.mutate({ list, id: entry.id, direction: "up" });
                  }}
                >
                  <span aria-hidden="true">↑</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${entry.name} down`}
                  disabled={busy || index === items.length - 1}
                  onClick={() => {
                    setError(undefined);
                    move.mutate({ list, id: entry.id, direction: "down" });
                  }}
                >
                  <span aria-hidden="true">↓</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Edit ${entry.name}`}
                  onClick={() => {
                    setError(undefined);
                    setEditing(entry);
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Remove ${entry.name}`}
                  disabled={busy}
                  onClick={() => {
                    setError(undefined);
                    archive.mutate({ list, id: entry.id });
                  }}
                >
                  Remove
                </Button>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      {isAdmin ? <SettingForm list={list} submitLabel={`Add ${noun}`} save={addItem} /> : null}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {noun}</DialogTitle>
            <DialogDescription>Records in it show the new name at once.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <SettingForm
              list={list}
              initial={editing}
              submitLabel="Save"
              save={async (v) => {
                await update.mutateAsync({
                  list,
                  id: editing.id,
                  name: v.name,
                  ...(KINDS[list].length ? { kind: v.kind as StageKind | StatusKind } : {}),
                  ...(list === "stage" ? { probability: v.probability } : {}),
                });
                setEditing(null);
                await refresh();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

interface FormValues {
  name: string;
  kind: string;
  probability: number;
}

/** Name, plus kind for stages and statuses and probability for stages: to add or to edit. */
function SettingForm({
  list,
  initial,
  submitLabel,
  save,
}: {
  list: SettingList;
  initial?: SettingItem;
  submitLabel: string;
  save: (values: FormValues) => Promise<unknown>;
}) {
  const id = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState(initial?.kind ?? "open");
  const [probability, setProbability] = useState(String(initial?.probability ?? 0));
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const kinds = KINDS[list];
  const noun = NOUN[list];

  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        if (!name.trim()) {
          setError(`Enter a name for the ${noun}.`);
          return;
        }
        const percent = Number(probability);
        if (list === "stage" && !(Number.isInteger(percent) && percent >= 0 && percent <= 100)) {
          setError("Use a whole number from 0 to 100 for the chance of winning.");
          return;
        }
        setPending(true);
        save({ name: name.trim(), kind, probability: percent }).then(
          () => {
            setPending(false);
            if (!initial) setName("");
          },
          (failure: unknown) => {
            setPending(false);
            setError(failure instanceof Error ? failure.message : "That didn't save. Try again.");
          },
        );
      }}
    >
      {error ? (
        <div className="sm:col-span-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      <Field id={`${id}-name`} label={initial ? "Name" : `New ${noun}`}>
        <Input
          value={name}
          autoComplete="off"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </Field>
      {kinds.length ? (
        <Field id={`${id}-kind`} label="Kind">
          <NativeSelect
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
            }}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {labelOf(k)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {list === "stage" ? (
        <Field id={`${id}-probability`} label="Chance %">
          <Input
            inputMode="numeric"
            className="sm:w-24"
            value={probability}
            onChange={(e) => {
              setProbability(e.target.value);
            }}
          />
        </Field>
      ) : null}
      <Button type="submit" disabled={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}

function AddPipeline() {
  const trpc = useTRPC();
  const refresh = useRefresh();
  const id = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const create = useMutation(
    trpc.settings.createPipeline.mutationOptions({
      onSuccess: async () => {
        setName("");
        await refresh();
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  return (
    <form
      noValidate
      className="grid gap-3 sm:max-w-md sm:grid-cols-[1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        if (!name.trim()) {
          setError("Enter a name for the pipeline.");
          return;
        }
        create.mutate({ name: name.trim() });
      }}
    >
      {error ? (
        <div className="sm:col-span-2">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      <Field id={`${id}-name`} label="New pipeline">
        <Input
          value={name}
          autoComplete="off"
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </Field>
      <Button type="submit" disabled={create.isPending}>
        Add pipeline
      </Button>
    </form>
  );
}
