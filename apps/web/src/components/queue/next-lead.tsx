"use client";

import { Button } from "@leadline/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";

/**
 * "Next lead" (task 5.6): lets go of the lead this person was calling, claims the one that has
 * waited longest that nobody else is calling, and opens it.
 */
export function NextLead({ variant = "default" }: { variant?: "default" | "outline" }) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string>();
  const next = useMutation(
    trpc.queue.next.mutationOptions({
      onSuccess: async (claim) => {
        await queryClient.invalidateQueries({ queryKey: trpc.queue.claim.pathKey() });
        if (claim) {
          setMessage(undefined);
          router.push(recordPath("lead", claim.leadId));
        } else {
          setMessage("No leads are waiting for a call.");
        }
      },
      onError: (e) => {
        setMessage(e.message);
      },
    }),
  );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant={variant}
        disabled={next.isPending}
        onClick={() => {
          next.mutate();
        }}
      >
        {next.isPending ? "Finding a lead…" : "Next lead"}
      </Button>
      <span role="status" className="text-sm text-muted-foreground empty:hidden">
        {message}
      </span>
    </span>
  );
}
