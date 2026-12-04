"use client";

import type { ListType } from "@leadline/core/schemas";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/** Notes that this person opened the record, for "Recently viewed" on the dashboard. */
export function NoteView({ type, id }: { type: ListType; id: string }) {
  const trpc = useTRPC();
  const { mutate } = useMutation(trpc.home.viewed.mutationOptions());
  useEffect(() => {
    // Best effort: a failure only means the record is missing from "Recently viewed".
    mutate({ type, id });
  }, [mutate, type, id]);
  return null;
}
