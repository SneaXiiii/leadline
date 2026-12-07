"use client";

import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/trpc/client.tsx";

const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

/**
 * Who is calling this lead (task 5.6): "You're calling this lead" with a way to let it go, or
 * "Sara is calling this lead" so nobody else rings at the same time. Nothing when nobody is.
 */
export function CallClaim({ leadId }: { leadId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const claim = useQuery({
    ...trpc.queue.claim.queryOptions({ leadId }),
    // Claims change as people work the queue; look again every half minute.
    refetchInterval: 30_000,
  });
  const release = useMutation(
    trpc.queue.release.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.queue.claim.pathKey() }),
    }),
  );
  const current = claim.data;
  if (!current) return null;
  if (!current.mine) {
    return <Alert>{current.name} is calling this lead.</Alert>;
  }
  return (
    <Alert className="flex flex-wrap items-center justify-between gap-2">
      <span>
        You&apos;re calling this lead. It stays yours until {time.format(current.expiresAt)}, and
        logging activity keeps it longer.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={release.isPending}
        onClick={() => {
          release.mutate({ leadId });
        }}
      >
        Release
      </Button>
    </Alert>
  );
}
