import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { ConflictError, ValidationError } from "../errors.ts";
import { FakeClock } from "../providers/clock.ts";
import { createContact } from "../records/contacts.ts";
import { createDeal } from "../records/deals.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import {
  cancelTask,
  completeTask,
  createTask,
  listRecordTasks,
  listTasks,
  rescheduleTask,
} from "./tasks.ts";

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

/** A workspace in Karachi time (UTC+5), a member, a teammate and a contact in Dubai (UTC+4). */
async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const other = await createUser(db, { fullName: "Omar" });
  await addMember(db, workspaceId, other.id, "member");
  const actor = await memberOf(db, user.id);
  const teammate = await memberOf(db, other.id);
  const contact = await createContact(db, actor, { firstName: "Sara", timezone: "Asia/Dubai" });
  // Friday 4 Dec 2026, 14:00 in Karachi.
  const clock = new FakeClock("2026-12-04T09:00:00Z");
  return { actor, teammate, contact, clock, record: { type: "contact", id: contact.id } as const };
}

describe("tasks and callbacks (task 3.6)", () => {
  test("with a fake clock, a callback becomes overdue; an overlapping one is refused", async ({
    db,
  }) => {
    const { actor, record, clock } = await setUp(db);
    // 15:00 for Sara in Dubai is 11:00 UTC, 16:00 in Karachi: today, not yet late.
    const callback = await createTask(
      db,
      actor,
      { kind: "callback", title: "Call Sara back", due: "2026-12-04T15:00", record },
      { clock },
    );
    expect(callback).toMatchObject({
      kind: "callback",
      timezone: "Asia/Dubai",
      overdue: false,
      contact: { name: "Sara" },
      record: { type: "contact", name: "Sara" },
    });
    expect(callback.dueAt.toISOString()).toBe("2026-12-04T11:00:00.000Z");
    expect(callback.endsAt?.toISOString()).toBe("2026-12-04T11:15:00.000Z");

    const today = () => listTasks(db, actor, { view: "today" }, { clock });
    const overdue = () => listTasks(db, actor, { view: "overdue" }, { clock });
    expect((await today()).map((t) => t.id)).toEqual([callback.id]);
    expect(await overdue()).toEqual([]);

    // During the slot it isn't late yet; once the slot has ended it is.
    clock.set("2026-12-04T11:10:00Z");
    expect(await overdue()).toEqual([]);
    clock.set("2026-12-04T11:16:00Z");
    expect((await overdue()).map((t) => [t.id, t.overdue])).toEqual([[callback.id, true]]);
    expect(await today()).toEqual([]);

    // Another callback with Sara overlapping 15:00-15:15 Dubai time is refused by the database.
    clock.set("2026-12-04T09:00:00Z");
    await expect(
      createTask(
        db,
        actor,
        { kind: "callback", title: "Again", due: "2026-12-04T15:10", record },
        { clock },
      ),
    ).rejects.toThrow("There's already a callback with this person at that time.");
    // Right after the slot is fine.
    await createTask(
      db,
      actor,
      { kind: "callback", title: "Follow-up", due: "2026-12-04T15:15", record },
      { clock },
    );
  });

  test("the overlap rule is the database's, not just the service's", async ({ db }) => {
    const { actor, contact } = await setUp(db);
    const insert = (start: string, end: string) =>
      withUser(db, actor.userId, (tx) =>
        tx.insert(schema.tasks).values({
          workspaceId: actor.workspaceId,
          kind: "callback",
          title: "x",
          dueAt: new Date(start),
          endsAt: new Date(end),
          timezone: "Asia/Karachi",
          contactId: contact.id,
        }),
      );
    await insert("2026-12-10T10:00:00Z", "2026-12-10T10:30:00Z");
    const refused = await rejectedBy(db, () =>
      insert("2026-12-10T10:20:00Z", "2026-12-10T10:40:00Z"),
    );
    expect(refused).toMatch(/tasks_callbacks_dont_overlap/);
  });

  test("done or cancelled callbacks free the slot; tasks don't block anything", async ({ db }) => {
    const { actor, record, clock } = await setUp(db);
    const first = await createTask(
      db,
      actor,
      { kind: "callback", title: "A", due: "2026-12-05T10:00", record },
      { clock },
    );
    await cancelTask(db, actor, { id: first.id }, { clock });
    const second = await createTask(
      db,
      actor,
      { kind: "callback", title: "B", due: "2026-12-05T10:00", record },
      { clock },
    );
    const done = await completeTask(db, actor, { id: second.id }, { clock });
    expect(done.status).toBe("done");
    await createTask(
      db,
      actor,
      { kind: "callback", title: "C", due: "2026-12-05T10:05", record },
      { clock },
    );
    // Plain tasks at the same time are fine.
    for (const title of ["Send quote", "Check stock"]) {
      await createTask(db, actor, { title, due: "2026-12-05T10:00", record }, { clock });
    }
    // Soonest first: the tasks at 10:00, then callback C at 10:05 (all in Sara's Dubai time).
    expect((await listRecordTasks(db, actor, { record }, { clock })).map((t) => t.title)).toEqual([
      "Send quote",
      "Check stock",
      "C",
    ]);
  });

  test("today, overdue and upcoming are per person, in the workspace's day", async ({ db }) => {
    const { actor, teammate, record, clock } = await setUp(db);
    // 23:30 Karachi is still today; 00:30 tomorrow isn't.
    const late = await createTask(db, actor, { title: "Late", due: "2026-12-04T23:30" }, { clock });
    const tomorrow = await createTask(
      db,
      actor,
      { title: "Tomorrow", due: "2026-12-05T00:30" },
      { clock },
    );
    const theirs = await createTask(
      db,
      actor,
      { title: "Theirs", due: "2026-12-04T18:00", assignedTo: teammate.userId, record },
      { clock },
    );
    expect((await listTasks(db, actor, { view: "today" }, { clock })).map((t) => t.id)).toEqual([
      late.id,
    ]);
    expect(
      (await listTasks(db, actor, { view: "today", mine: false }, { clock })).map((t) => t.id),
    ).toEqual([theirs.id, late.id]);
    expect((await listTasks(db, teammate, { view: "today" }, { clock }))[0]?.assignee).toBe("Omar");
    expect((await listTasks(db, actor, { view: "upcoming" }, { clock })).map((t) => t.id)).toEqual([
      tomorrow.id,
    ]);
  });

  test("bad requests are refused", async ({ db }) => {
    const { actor, record, clock } = await setUp(db);
    await expect(
      createTask(db, actor, { title: "Past", due: "2026-12-04T09:00" }, { clock }),
    ).rejects.toThrow(ValidationError);
    await expect(
      createTask(
        db,
        actor,
        { kind: "callback", title: "Nobody", due: "2026-12-05T09:00" },
        { clock },
      ),
    ).rejects.toThrow(ValidationError);
    const deal = await createDeal(db, actor, { name: "No contact" });
    await expect(
      createTask(
        db,
        actor,
        {
          kind: "callback",
          title: "x",
          due: "2026-12-05T09:00",
          record: { type: "deal", id: deal.id },
        },
        { clock },
      ),
    ).rejects.toThrow(ValidationError);
    const stranger = await createUser(db);
    await expect(
      createTask(
        db,
        actor,
        { title: "x", due: "2026-12-05T09:00", assignedTo: stranger.id, record },
        { clock },
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      createContact(db, actor, { firstName: "Z", timezone: "Mars/Olympus" }),
    ).rejects.toThrow("Choose a timezone such as Asia/Karachi.");
  });

  test("rescheduling keeps the slot length and the overlap rule", async ({ db }) => {
    const { actor, record, clock } = await setUp(db);
    const a = await createTask(
      db,
      actor,
      { kind: "callback", title: "A", due: "2026-12-05T10:00", durationMinutes: 30, record },
      { clock },
    );
    await createTask(
      db,
      actor,
      { kind: "callback", title: "B", due: "2026-12-05T11:00", record },
      { clock },
    );
    const moved = await rescheduleTask(db, actor, { id: a.id, due: "2026-12-05T12:00" }, { clock });
    expect((moved.endsAt?.getTime() ?? 0) - moved.dueAt.getTime()).toBe(30 * 60_000);
    await expect(
      rescheduleTask(db, actor, { id: moved.id, due: "2026-12-05T10:50" }, { clock }),
    ).rejects.toThrow(ConflictError);
  });
});
