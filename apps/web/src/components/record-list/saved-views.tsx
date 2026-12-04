"use client";

import { viewSave, type ListType } from "@leadline/core/schemas";
import { Button } from "@leadline/ui/button";
import { Input } from "@leadline/ui/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";
import { closeMenu, Menu } from "./menu.tsx";

export interface ViewRef {
  id: string;
  name: string;
  query: string;
}

/**
 * The signed-in person's saved views for one list: open one, save the current list under a name,
 * or delete one. The open view is marked in the URL (`?view=…`) until the list changes.
 */
export function SavedViews({
  type,
  currentQuery,
  viewId,
  onOpen,
}: {
  type: ListType;
  /** The list's state as a query string, which is what a view saves. */
  currentQuery: string;
  viewId: string | null;
  onOpen: (view: ViewRef) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const nameId = useId();
  const errorId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const views = useQuery(trpc.views.list.queryOptions({ type }));
  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.views.list.queryKey() });

  const save = useMutation(
    trpc.views.save.mutationOptions({
      onSuccess: async (view) => {
        setName("");
        await refresh();
        onOpen(view);
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const remove = useMutation(
    trpc.views.delete.mutationOptions({
      onSuccess: refresh,
      onError: (e) => {
        setError(e.message);
      },
    }),
  );

  const active = views.data?.find((view) => view.id === viewId);

  return (
    <Menu label={active ? `View: ${active.name}` : "Saved views"} wide>
      {views.data?.length ? (
        <ul className="grid gap-1" aria-label="Your saved views">
          {views.data.map((view) => (
            <li key={view.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-current={view.id === viewId ? "true" : undefined}
                className="min-w-0 flex-1 truncate rounded px-2 py-1 text-left text-sm hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-[current]:font-semibold"
                onClick={(e) => {
                  closeMenu(e.currentTarget);
                  onOpen(view);
                }}
              >
                {view.name}
              </button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Delete view ${view.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  setError(undefined);
                  remove.mutate({ id: view.id });
                }}
              >
                <span aria-hidden="true">✕</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 py-1 text-sm text-muted-foreground">
          {views.isPending ? "Loading…" : "No saved views yet."}
        </p>
      )}
      <form
        noValidate
        className="mt-2 grid gap-2 border-t px-2 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = viewSave.safeParse({ type, name, query: currentQuery });
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message);
            return;
          }
          setError(undefined);
          save.mutate(parsed.data);
        }}
      >
        <label htmlFor={nameId} className="text-sm font-medium">
          Save this view as
        </label>
        <Input
          id={nameId}
          value={name}
          maxLength={80}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        {error ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save view"}
        </Button>
      </form>
    </Menu>
  );
}
