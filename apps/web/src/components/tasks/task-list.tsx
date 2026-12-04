"use client";

import type { TaskItem } from "@leadline/core";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";

/** "Fri 4 Dec, 15:00" in the timezone the task was set in, plus the zone's name. */
function when(task: TaskItem): string {
  const format = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: task.timezone,
  });
  const end = task.endsAt
    ? new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: task.timezone,
      }).format(task.endsAt)
    : null;
  return `${format.format(task.dueAt)}${end ? `–${end}` : ""} (${task.timezone.replace("_", " ")})`;
}

/** Open tasks and callbacks with Done and Cancel. Shows the record each is about unless told not to. */
export function TaskList({
  tasks,
  showRecord = true,
  empty,
}: {
  tasks: TaskItem[];
  showRecord?: boolean;
  empty: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.tasks.list.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.tasks.forRecord.pathKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.home.dashboard.pathKey() }),
    ]);
  };
  const onError = (e: { message: string }) => {
    setError(e.message);
  };
  const complete = useMutation(
    trpc.tasks.complete.mutationOptions({ onSuccess: refresh, onError }),
  );
  const cancel = useMutation(trpc.tasks.cancel.mutationOptions({ onSuccess: refresh, onError }));
  const busy = complete.isPending || cancel.isPending;

  if (tasks.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="grid gap-2">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ul className="grid divide-y">
        {tasks.map((task) => (
          <li key={task.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2">
            <div className="grid min-w-0 flex-1 gap-0.5">
              <span className="font-medium break-words">
                {task.kind === "callback" ? "Callback: " : ""}
                {task.title}
                {task.overdue ? (
                  <span className="ml-2 rounded border border-destructive px-1.5 py-0.5 text-xs text-destructive">
                    Overdue
                  </span>
                ) : null}
              </span>
              <span className="text-sm text-muted-foreground">
                {when(task)}
                {task.assignee ? ` · ${task.assignee}` : ""}
              </span>
              {showRecord && task.record ? (
                <Link
                  href={recordPath(task.record.type, task.record.id)}
                  className="text-sm underline-offset-4 hover:underline"
                >
                  {task.record.name || "(no name)"}
                </Link>
              ) : null}
              {task.notes ? (
                <p className="text-sm break-words whitespace-pre-line">{task.notes}</p>
              ) : null}
            </div>
            <div className="flex gap-1">
              <Button
                size="sm"
                variant="outline"
                aria-label={`Mark "${task.title}" done`}
                disabled={busy}
                onClick={() => {
                  setError(undefined);
                  complete.mutate({ id: task.id });
                }}
              >
                Done
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Cancel "${task.title}"`}
                disabled={busy}
                onClick={() => {
                  setError(undefined);
                  cancel.mutate({ id: task.id });
                }}
              >
                Cancel
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
