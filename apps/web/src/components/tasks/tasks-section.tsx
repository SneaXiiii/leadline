"use client";

import type { ListType } from "@leadline/core/schemas";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useTRPC } from "@/trpc/client.tsx";
import { AddTask } from "./add-task.tsx";
import { TaskList } from "./task-list.tsx";

/** Open tasks and callbacks about a record, on its detail page. */
export function TasksSection({
  record,
  zone,
  canCallback,
}: {
  record: { type: ListType; id: string };
  zone: string;
  canCallback: boolean;
}) {
  const trpc = useTRPC();
  const headingId = useId();
  const tasks = useQuery(trpc.tasks.forRecord.queryOptions({ record }));
  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-lg font-semibold">
          Tasks
        </h2>
        <AddTask record={record} zone={zone} canCallback={canCallback} />
      </div>
      {tasks.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <TaskList tasks={tasks.data ?? []} showRecord={false} empty="Nothing to do here yet." />
      )}
    </section>
  );
}
