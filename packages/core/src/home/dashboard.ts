import type { Db } from "@leadline/db";
import { systemClock, type Clock } from "../providers/clock.ts";
import { listTasks, type TaskItem } from "../tasks/tasks.ts";
import type { Member } from "../workspaces/membership.ts";
import { listRecentlyViewed, type RecentRecord } from "./recent.ts";

export interface Dashboard {
  /** My open tasks and callbacks due later today. */
  today: TaskItem[];
  /** My callbacks whose slot has passed without being done. */
  overdueCallbacks: TaskItem[];
  recentlyViewed: RecentRecord[];
}

/** The home page: the actor's own work for today, missed callbacks, and records they opened. */
export async function getDashboard(
  db: Db,
  actor: Member,
  deps: Partial<{ clock: Clock }> = {},
): Promise<Dashboard> {
  const clock = deps.clock ?? systemClock;
  // One after another: each runs in its own transaction on the same connection pool.
  const today = await listTasks(db, actor, { view: "today", mine: true }, { clock });
  const overdueCallbacks = await listTasks(
    db,
    actor,
    { view: "overdue", mine: true, kind: "callback" },
    { clock },
  );
  const recentlyViewed = await listRecentlyViewed(db, actor, {});
  return { today, overdueCallbacks, recentlyViewed };
}
