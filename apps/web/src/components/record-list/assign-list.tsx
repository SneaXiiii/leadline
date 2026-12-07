"use client";

import type { ListQuery } from "@leadline/core/schemas";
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
import { NativeSelect } from "@leadline/ui/native-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/**
 * "Assign" for a list view (task 5.1): gives every record the list shows now (its search and
 * filters) to one person.
 */
export function AssignList({
  view,
  noun,
  total,
}: {
  view: Omit<ListQuery, "cursor" | "limit" | "sort">;
  noun: string;
  total: number | null;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const team = useQuery({ ...trpc.members.list.queryOptions(), enabled: open });
  const assign = useMutation(
    trpc.records.assign.mutationOptions({
      onSuccess: async ({ assigned }) => {
        await queryClient.invalidateQueries({ queryKey: trpc.records.list.pathKey() });
        setOpen(false);
        setDone(`${assigned.toLocaleString("en-US")} ${noun} assigned.`);
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );

  return (
    <>
      <Button
        variant="outline"
        disabled={!total}
        onClick={() => {
          setError(undefined);
          setDone(undefined);
          setOwnerId("");
          setOpen(true);
        }}
      >
        Assign
      </Button>
      {done ? (
        <span role="status" className="self-center text-sm">
          {done}
        </span>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Assign {total?.toLocaleString("en-US") ?? ""} {noun}
            </DialogTitle>
            <DialogDescription>
              Every one of the {noun} this list shows now, with its search and filters, goes to the
              person you choose.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!ownerId) {
                setError("Choose who to assign them to.");
                return;
              }
              setError(undefined);
              assign.mutate({ ...view, ownerId });
            }}
          >
            <Field id={`${id}-owner`} label="Assign to" error={error}>
              <NativeSelect
                value={ownerId}
                onChange={(e) => {
                  setOwnerId(e.target.value);
                }}
              >
                <option value="">Choose a person…</option>
                {team.data?.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.fullName || person.email}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {assign.error && !error ? <Alert tone="error">{assign.error.message}</Alert> : null}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={assign.isPending}>
                {assign.isPending ? "Assigning…" : "Assign"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
