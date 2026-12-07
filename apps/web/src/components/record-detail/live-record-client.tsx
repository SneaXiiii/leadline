"use client";

import type { ListType } from "@leadline/core/schemas";
import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { viewingText } from "./viewing-text.ts";

const TABLES: Record<ListType, string> = {
  contact: "contacts",
  account: "accounts",
  lead: "leads",
  deal: "deals",
  case: "cases",
};

interface Viewer {
  userId: string;
  name: string;
}

/**
 * Keeps a detail page live (task 5.5): when someone saves the record, the page reloads its data
 * without a full reload, and it shows who else has the record open. Realtime applies each
 * person's own visibility rules to both (migration 0024).
 */
export function LiveRecordClient({ type, id, me }: { type: ListType; id: string; me: Viewer }) {
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [others, setOthers] = useState<Viewer[]>([]);

  useEffect(() => {
    const supabase = supabaseBrowser();
    const channels: RealtimeChannel[] = [];
    // Set when the page unmounts, possibly while the token below is still being set.
    const life = { stopped: false };

    void (async () => {
      // Private channels need the visitor's token before they join.
      await supabase.realtime.setAuth();
      if (life.stopped) return;

      // Saved changes to this record. Server components re-render with the new values; open
      // forms keep what the person typed (a clash is caught on save, task 5.4).
      channels.push(
        supabase
          .channel(`changes:${type}:${id}`)
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: TABLES[type], filter: `id=eq.${id}` },
            () => {
              router.refresh();
              void queryClient.invalidateQueries({ queryKey: trpc.history.list.pathKey() });
            },
          )
          .subscribe(),
      );

      // Who has the record open, one entry per person however many tabs they have.
      const presence = supabase.channel(`record:${type}:${id}`, {
        config: { private: true, presence: { key: me.userId } },
      });
      presence
        .on("presence", { event: "sync" }, () => {
          const state = presence.presenceState<{ name: string }>();
          setOthers(
            Object.entries(state)
              .filter(([userId]) => userId !== me.userId)
              .map(([userId, metas]) => ({ userId, name: metas[0]?.name ?? "Someone" }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        })
        .subscribe((status) => {
          if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED)
            void presence.track({ name: me.name });
        });
      channels.push(presence);
    })();

    return () => {
      life.stopped = true;
      for (const channel of channels) void supabase.removeChannel(channel);
    };
  }, [type, id, me.userId, me.name, router, queryClient, trpc]);

  return (
    <p role="status" className="text-sm text-muted-foreground empty:hidden">
      {viewingText(others.map((o) => o.name))}
    </p>
  );
}
