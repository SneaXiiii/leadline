"use client";

import { TASK_VIEWS, type TaskView } from "@leadline/core/schemas";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TaskList } from "@/components/tasks/task-list.tsx";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

const LABELS: Record<TaskView, string> = {
  today: "Due today",
  overdue: "Overdue",
  upcoming: "Upcoming",
};
const EMPTY: Record<TaskView, string> = {
  today: "Nothing due today. Add tasks and callbacks from a contact, lead, deal or case.",
  overdue: "Nothing overdue.",
  upcoming: "Nothing scheduled after today.",
};

/** The Due today / Overdue / Upcoming views, mine or everyone's; the choice lives in the URL. */
export function TasksPanel() {
  const trpc = useTRPC();
  const params = useSearchParams();
  const view = TASK_VIEWS.find((v) => v === params.get("view")) ?? "today";
  const mine = params.get("who") !== "everyone";
  const tasks = useQuery(trpc.tasks.list.queryOptions({ view, mine }));
  const href = (next: { view?: TaskView; mine?: boolean }) => {
    const query = new URLSearchParams({ view: next.view ?? view });
    if (!(next.mine ?? mine)) query.set("who", "everyone");
    return `/tasks?${query.toString()}`;
  };
  const tab = "rounded-md border px-3 py-1.5 text-sm";
  const current = "border-primary bg-primary text-primary-foreground";

  return (
    <div className="grid gap-4">
      <nav aria-label="Task views" className="flex flex-wrap gap-2">
        {TASK_VIEWS.map((v) => (
          <Link
            key={v}
            href={href({ view: v })}
            aria-current={v === view ? "page" : undefined}
            className={`${tab} ${v === view ? current : "hover:bg-accent"}`}
          >
            {LABELS[v]}
          </Link>
        ))}
        <Link href={href({ mine: !mine })} className={`${tab} hover:bg-accent`}>
          {mine ? "Show everyone's" : "Show only mine"}
        </Link>
      </nav>
      <section aria-label={LABELS[view]} className="rounded-xl border p-4">
        {tasks.isPending ? (
          <LoadingLines />
        ) : (
          <TaskList tasks={tasks.data ?? []} empty={EMPTY[view]} />
        )}
      </section>
    </div>
  );
}
