"use client";

import { Alert } from "@leadline/ui/alert";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { TYPE_NAMES } from "@/components/record-form/fields.ts";
import { TaskList } from "@/components/tasks/task-list.tsx";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { LoadingLines } from "@/components/loading-lines.tsx";

function Panel({
  title,
  more,
  children,
}: {
  title: string;
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="grid content-start gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {more}
      </div>
      {children}
    </section>
  );
}

const moreClass = "text-sm underline-offset-4 hover:underline";

/** My tasks due today, my missed callbacks, and the records I opened last. */
export function DashboardPanel() {
  const trpc = useTRPC();
  const dashboard = useQuery(trpc.home.dashboard.queryOptions());

  if (dashboard.error) return <Alert tone="error">{dashboard.error.message}</Alert>;
  if (dashboard.isPending) return <LoadingLines lines={6} />;
  const { today, overdueCallbacks, recentlyViewed } = dashboard.data;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel
        title="My tasks today"
        more={
          <Link href="/tasks" className={moreClass}>
            All tasks
          </Link>
        }
      >
        <TaskList tasks={today} empty="Nothing left for today." />
      </Panel>
      <Panel
        title="Overdue callbacks"
        more={
          <Link href="/tasks?view=overdue" className={moreClass}>
            All overdue
          </Link>
        }
      >
        <TaskList tasks={overdueCallbacks} empty="No missed callbacks." />
      </Panel>
      <Panel title="Recently viewed">
        {recentlyViewed.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Records you open will show up here. Start with your{" "}
            <Link href="/leads" className="underline underline-offset-4">
              leads
            </Link>{" "}
            or{" "}
            <Link href="/contacts" className="underline underline-offset-4">
              contacts
            </Link>
            .
          </p>
        ) : (
          <ul className="grid divide-y">
            {recentlyViewed.map((r) => (
              <li key={`${r.type}:${r.id}`} className="flex flex-wrap items-baseline gap-x-2 py-2">
                <Link
                  href={recordPath(r.type, r.id)}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {r.name || "(no name)"}
                </Link>
                <span className="text-sm text-muted-foreground">{TYPE_NAMES[r.type]}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
