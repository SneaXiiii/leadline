import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { systemClock, type Clock } from "../providers/clock.ts";
import { asActor, auditCreated, created, found, saveChanges } from "../records/shared.ts";
import type { ListType } from "../schemas/lists.ts";
import {
  recordTasksQuery,
  taskById,
  taskCreate,
  taskList,
  taskReschedule,
} from "../schemas/tasks.ts";
import { linksFor } from "../timeline/log-activity.ts";
import type { Member } from "../workspaces/membership.ts";
import { dayBounds, zonedToInstant } from "./zoned-time.ts";

const { accounts, cases, contacts, deals, leads, memberships, tasks, users, workspaces } = schema;
const assignee = alias(users, "assignee");

export type Task = typeof tasks.$inferSelect;

export interface TaskItem {
  id: string;
  version: number;
  kind: "task" | "callback";
  title: string;
  notes: string;
  dueAt: Date;
  endsAt: Date | null;
  /** The timezone the time was set in, to show it as the contact sees it. */
  timezone: string;
  status: "open" | "done" | "cancelled";
  overdue: boolean;
  assignee: string | null;
  assignedTo: string | null;
  contact: { id: string; name: string } | null;
  /** The record it's about, most specific first (case, deal, lead, contact, company). */
  record: { type: ListType; id: string; name: string } | null;
}

export interface TaskDeps {
  clock: Clock;
}

/** A minute's grace, so "now" chosen in a form isn't refused as past by the time it arrives. */
const GRACE_MS = 60_000;

const contactName = sql<string>`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`;
const leadName = sql<string>`coalesce(nullif(btrim(${leads.firstName} || ' ' || ${leads.lastName}), ''), ${leads.companyName}, '')`;

async function workspaceZone(tx: Transaction, actor: Member): Promise<string> {
  const [row] = await tx
    .select({ timezone: workspaces.timezone })
    .from(workspaces)
    .where(eq(workspaces.id, actor.workspaceId));
  return row?.timezone ?? "Asia/Karachi";
}

/** Tasks with what they're about and who does them, as people see them. */
async function selectItems(
  tx: Transaction,
  actor: Member,
  where: SQL | undefined,
  now: Date,
  limit = 200,
): Promise<TaskItem[]> {
  const rows = await tx
    .select({
      id: tasks.id,
      version: tasks.version,
      kind: tasks.kind,
      title: tasks.title,
      notes: tasks.notes,
      dueAt: tasks.dueAt,
      endsAt: tasks.endsAt,
      timezone: tasks.timezone,
      status: tasks.status,
      assignedTo: tasks.assignedTo,
      assignee: sql<string | null>`coalesce(nullif(${assignee.fullName}, ''), ${assignee.email})`,
      contactId: tasks.contactId,
      contactName,
      accountId: tasks.accountId,
      accountName: accounts.name,
      leadId: tasks.leadId,
      leadName,
      dealId: tasks.dealId,
      dealName: deals.name,
      caseId: tasks.caseId,
      caseName: cases.subject,
    })
    .from(tasks)
    .leftJoin(assignee, eq(assignee.id, tasks.assignedTo))
    .leftJoin(contacts, eq(contacts.id, tasks.contactId))
    .leftJoin(accounts, eq(accounts.id, tasks.accountId))
    .leftJoin(leads, eq(leads.id, tasks.leadId))
    .leftJoin(deals, eq(deals.id, tasks.dealId))
    .leftJoin(cases, eq(cases.id, tasks.caseId))
    .where(and(eq(tasks.workspaceId, actor.workspaceId), notArchived(tasks), where))
    .orderBy(asc(tasks.dueAt), asc(tasks.id))
    .limit(limit);
  return rows.map((r) => {
    const record: TaskItem["record"] =
      r.caseId && r.caseName !== null
        ? { type: "case", id: r.caseId, name: r.caseName }
        : r.dealId && r.dealName !== null
          ? { type: "deal", id: r.dealId, name: r.dealName }
          : r.leadId
            ? { type: "lead", id: r.leadId, name: r.leadName }
            : r.contactId
              ? { type: "contact", id: r.contactId, name: r.contactName }
              : r.accountId && r.accountName !== null
                ? { type: "account", id: r.accountId, name: r.accountName }
                : null;
    return {
      id: r.id,
      version: r.version,
      kind: r.kind,
      title: r.title,
      notes: r.notes,
      dueAt: r.dueAt,
      endsAt: r.endsAt,
      timezone: r.timezone,
      status: r.status,
      overdue: r.status === "open" && (r.endsAt ?? r.dueAt).getTime() < now.getTime(),
      assignee: r.assignee,
      assignedTo: r.assignedTo,
      contact: r.contactId ? { id: r.contactId, name: r.contactName } : null,
      record,
    };
  });
}

async function lockTask(tx: Transaction, actor: Member, id: string): Promise<Task> {
  const [row] = await tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.workspaceId, actor.workspaceId), notArchived(tasks)))
    .for("update");
  return found(row, "task");
}

async function itemById(tx: Transaction, actor: Member, id: string, now: Date) {
  const [item] = await selectItems(tx, actor, eq(tasks.id, id), now, 1);
  return found(item, "task");
}

/**
 * Adds a task or schedules a callback. The time is read in the contact's timezone when there is
 * a contact (their "3 pm"), else the workspace's. Two open callbacks with the same contact can't
 * overlap: the database refuses it.
 */
export async function createTask(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<TaskDeps> = {},
): Promise<TaskItem> {
  assertCan(actor, "tasks.manage");
  const { clock } = { clock: systemClock, ...deps };
  const data = taskCreate.parse(input);
  const now = clock.now();
  return asActor(db, actor, async (tx) => {
    const links = data.record
      ? await linksFor(tx, actor, data.record)
      : { contactId: null, accountId: null, leadId: null, dealId: null, caseId: null };
    if (data.kind === "callback" && !links.contactId) {
      throw new ValidationError("Some fields need fixing.", [
        { path: "record", message: "A callback needs a contact to call." },
      ]);
    }
    let timezone = await workspaceZone(tx, actor);
    if (links.contactId) {
      const [contact] = await tx
        .select({ timezone: contacts.timezone })
        .from(contacts)
        .where(eq(contacts.id, links.contactId));
      timezone = contact?.timezone ?? timezone;
    }
    const dueAt = zonedToInstant(data.due, timezone);
    if (dueAt.getTime() < now.getTime() - GRACE_MS) {
      throw new ValidationError("Some fields need fixing.", [
        { path: "due", message: "That time has already passed." },
      ]);
    }
    const assignedTo = data.assignedTo ?? actor.userId;
    if (assignedTo !== actor.userId) {
      const [member] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(eq(memberships.workspaceId, actor.workspaceId), eq(memberships.userId, assignedTo)),
        );
      if (!member) {
        throw new ValidationError("Some fields need fixing.", [
          { path: "assignedTo", message: "Choose someone on the team." },
        ]);
      }
    }
    const [row] = await tx
      .insert(tasks)
      .values({
        ...created(actor),
        kind: data.kind,
        title: data.title,
        notes: data.notes,
        dueAt,
        endsAt:
          data.kind === "callback"
            ? new Date(dueAt.getTime() + data.durationMinutes * 60_000)
            : null,
        timezone,
        assignedTo,
        ...links,
      })
      .returning();
    const task = found(row, "task");
    await auditCreated(tx, actor, "task", task);
    return itemById(tx, actor, task.id, now);
  });
}

async function changeStatus(
  db: Db,
  actor: Member,
  input: unknown,
  status: "done" | "cancelled" | "open",
  deps: Partial<TaskDeps>,
): Promise<TaskItem> {
  assertCan(actor, "tasks.manage");
  const { clock } = { clock: systemClock, ...deps };
  const { id } = taskById.parse(input);
  const now = clock.now();
  return asActor(db, actor, async (tx) => {
    const before = await lockTask(tx, actor, id);
    await saveChanges(
      tx,
      actor,
      "task",
      before,
      { status, completedAt: status === "done" ? now : null },
      (set) => tx.update(tasks).set(set).where(eq(tasks.id, id)).returning(),
    );
    return itemById(tx, actor, id, now);
  });
}

export const completeTask = (db: Db, actor: Member, input: unknown, deps: Partial<TaskDeps> = {}) =>
  changeStatus(db, actor, input, "done", deps);
export const cancelTask = (db: Db, actor: Member, input: unknown, deps: Partial<TaskDeps> = {}) =>
  changeStatus(db, actor, input, "cancelled", deps);
export const reopenTask = (db: Db, actor: Member, input: unknown, deps: Partial<TaskDeps> = {}) =>
  changeStatus(db, actor, input, "open", deps);

/** Moves a task or callback to a new time (in the timezone it was set in). */
export async function rescheduleTask(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<TaskDeps> = {},
): Promise<TaskItem> {
  assertCan(actor, "tasks.manage");
  const { clock } = { clock: systemClock, ...deps };
  const data = taskReschedule.parse(input);
  const now = clock.now();
  return asActor(db, actor, async (tx) => {
    const before = await lockTask(tx, actor, data.id);
    const dueAt = zonedToInstant(data.due, before.timezone);
    if (dueAt.getTime() < now.getTime() - GRACE_MS) {
      throw new ValidationError("Some fields need fixing.", [
        { path: "due", message: "That time has already passed." },
      ]);
    }
    const minutes =
      data.durationMinutes ??
      (before.endsAt ? (before.endsAt.getTime() - before.dueAt.getTime()) / 60_000 : 0);
    await saveChanges(
      tx,
      actor,
      "task",
      before,
      {
        dueAt,
        endsAt: before.kind === "callback" ? new Date(dueAt.getTime() + minutes * 60_000) : null,
      },
      (set) => tx.update(tasks).set(set).where(eq(tasks.id, data.id)).returning(),
    );
    return itemById(tx, actor, data.id, now);
  });
}

/**
 * Open tasks for a view: "today" (due today in the workspace's timezone and not yet late),
 * "overdue" (past their time, or a callback past the end of its slot) or "upcoming" (after
 * today). Mine by default; everyone's on request.
 */
export async function listTasks(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<TaskDeps> = {},
): Promise<TaskItem[]> {
  assertCan(actor, "records.read");
  const { clock } = { clock: systemClock, ...deps };
  const { view, mine, kind } = taskList.parse(input);
  const now = clock.now();
  return asActor(db, actor, async (tx) => {
    const { start, end } = dayBounds(now, await workspaceZone(tx, actor));
    const late = sql`coalesce(${tasks.endsAt}, ${tasks.dueAt}) < ${now.toISOString()}::timestamptz`;
    const notLate = sql`coalesce(${tasks.endsAt}, ${tasks.dueAt}) >= ${now.toISOString()}::timestamptz`;
    const when =
      view === "overdue"
        ? late
        : view === "today"
          ? and(gte(tasks.dueAt, start), lt(tasks.dueAt, end), notLate)
          : gte(tasks.dueAt, end);
    return selectItems(
      tx,
      actor,
      and(
        eq(tasks.status, "open"),
        when,
        mine ? eq(tasks.assignedTo, actor.userId) : undefined,
        kind ? eq(tasks.kind, kind) : undefined,
      ),
      now,
    );
  });
}

/** Open tasks and callbacks about one record, soonest first. */
export async function listRecordTasks(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<TaskDeps> = {},
): Promise<TaskItem[]> {
  assertCan(actor, "records.read");
  const { clock } = { clock: systemClock, ...deps };
  const { record } = recordTasksQuery.parse(input);
  const column = {
    contact: tasks.contactId,
    account: tasks.accountId,
    lead: tasks.leadId,
    deal: tasks.dealId,
    case: tasks.caseId,
  }[record.type];
  return asActor(db, actor, (tx) =>
    selectItems(tx, actor, and(eq(tasks.status, "open"), eq(column, record.id)), clock.now()),
  );
}
