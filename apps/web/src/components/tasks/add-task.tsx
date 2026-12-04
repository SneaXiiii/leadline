"use client";

import { taskCreate, type ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadline/ui/dialog";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { Textarea } from "@leadline/ui/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/** An hour from now, on the hour, as a datetime-local value in the browser's clock. */
function nextHour(): string {
  const at = new Date(Date.now() + 60 * 60 * 1000);
  at.setMinutes(0, 0, 0);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/**
 * "Add task" on a record's page. A callback is a slot with the record's contact, at a time read
 * in their timezone (`zone`), so "15:00" means 15:00 where they are.
 */
export function AddTask({
  record,
  zone,
  canCallback,
}: {
  record: { type: ListType; id: string };
  /** The timezone times are read in: the contact's, else the workspace's. */
  zone: string;
  /** Whether there's a contact to call back. */
  canCallback: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"task" | "callback">(canCallback ? "callback" : "task");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(nextHour);
  const [minutes, setMinutes] = useState("15");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const create = useMutation(
    trpc.tasks.create.mutationOptions({
      onSuccess: async () => {
        setOpen(false);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.tasks.forRecord.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.tasks.list.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.home.dashboard.pathKey() }),
        ]);
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setTitle("");
          setNotes("");
          setDue(nextHour());
          setErrors({});
          setError(undefined);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Add task
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "callback" ? "Schedule a callback" : "Add a task"}</DialogTitle>
          <DialogDescription>Times are in {zone.replace("_", " ")} time.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            const parsed = taskCreate.safeParse({
              kind,
              title,
              notes,
              due,
              record,
              ...(kind === "callback" ? { durationMinutes: Number(minutes) } : {}),
            });
            if (!parsed.success) {
              setErrors(
                Object.fromEntries(
                  parsed.error.issues.map((i) => [String(i.path[0] ?? "title"), i.message]),
                ),
              );
              return;
            }
            setErrors({});
            create.mutate(parsed.data);
          }}
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          {canCallback ? (
            <fieldset className="flex flex-wrap gap-1">
              <legend className="sr-only">Kind of task</legend>
              {(["callback", "task"] as const).map((option) => (
                <label
                  key={option}
                  className="cursor-pointer rounded-md border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    name={`${id}-kind`}
                    className="sr-only"
                    checked={kind === option}
                    onChange={() => {
                      setKind(option);
                    }}
                  />
                  {option === "callback" ? "Callback" : "Task"}
                </label>
              ))}
            </fieldset>
          ) : null}
          <Field id={`${id}-title`} label="What" error={errors.title}>
            <Input
              value={title}
              autoComplete="off"
              placeholder={
                kind === "callback" ? "Call back about the quote" : "Send the price list"
              }
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-due`} label="When" error={errors.due}>
              <Input
                type="datetime-local"
                value={due}
                onChange={(e) => {
                  setDue(e.target.value);
                }}
              />
            </Field>
            {kind === "callback" ? (
              <Field id={`${id}-minutes`} label="Minutes" error={errors.durationMinutes}>
                <Input
                  inputMode="numeric"
                  value={minutes}
                  onChange={(e) => {
                    setMinutes(e.target.value);
                  }}
                />
              </Field>
            ) : null}
          </div>
          <Field id={`${id}-notes`} label="Notes" error={errors.notes}>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
              }}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={create.isPending}>
              {kind === "callback" ? "Schedule callback" : "Add task"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
