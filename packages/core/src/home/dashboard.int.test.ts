import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { NotFoundError } from "../errors.ts";
import { FakeClock } from "../providers/clock.ts";
import { createAccount } from "../records/accounts.ts";
import { archiveContact, createContact } from "../records/contacts.ts";
import { createTask } from "../tasks/tasks.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { getDashboard } from "./dashboard.ts";
import { listRecentlyViewed, noteRecordView } from "./recent.ts";

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

/** A Karachi workspace with an admin and a member teammate; Friday 4 Dec 2026, 14:00 there. */
async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const other = await createUser(db, { fullName: "Omar" });
  await addMember(db, workspaceId, other.id, "member");
  const actor = await memberOf(db, user.id);
  const teammate = await memberOf(db, other.id);
  const clock = new FakeClock("2026-12-04T09:00:00Z");
  return { actor, teammate, clock };
}

describe("home dashboard (task 3.8)", () => {
  test("shows my tasks today and my overdue callbacks, not a teammate's", async ({ db }) => {
    const { actor, teammate, clock } = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Hina" });
    const record = { type: "contact", id: contact.id } as const;
    const add = (who: Member, input: Record<string, unknown>) =>
      createTask(db, who, input, { clock });

    const mineToday = await add(actor, { title: "Send price list", due: "2026-12-04T17:00" });
    await add(actor, { title: "Next week", due: "2026-12-11T10:00" });
    const missed = await add(actor, {
      kind: "callback",
      title: "Call Hina back",
      due: "2026-12-04T14:30",
      record,
    });
    const lateTask = await add(actor, { title: "Plain task, late", due: "2026-12-04T14:45" });
    await add(teammate, { title: "Omar's task", due: "2026-12-04T17:00" });
    // The teammate's callback is with their own contact: Hina is the actor's (task 5.2).
    const bilal = await createContact(db, teammate, { firstName: "Bilal" });
    await add(teammate, {
      kind: "callback",
      title: "Omar's callback",
      due: "2026-12-04T15:00",
      record: { type: "contact", id: bilal.id },
    });
    clock.set("2026-12-04T11:00:00Z"); // 16:00 in Karachi: both callbacks and the late task passed.

    const dashboard = await getDashboard(db, actor, { clock });
    expect(dashboard.today.map((t) => t.id)).toEqual([mineToday.id]);
    expect(dashboard.overdueCallbacks.map((t) => t.id)).toEqual([missed.id]);
    expect(dashboard.overdueCallbacks.map((t) => t.id)).not.toContain(lateTask.id);

    const theirs = await getDashboard(db, teammate, { clock });
    expect(theirs.today.map((t) => t.title)).toEqual(["Omar's task"]);
    expect(theirs.overdueCallbacks.map((t) => t.title)).toEqual(["Omar's callback"]);
  });

  test("recently viewed: newest first, once each, archived and others' views left out", async ({
    db,
  }) => {
    const { actor, teammate, clock } = await setUp(db);
    const hina = await createContact(db, actor, { firstName: "Hina", lastName: "Baig" });
    const asad = await createContact(db, actor, { firstName: "Asad" });
    const company = await createAccount(db, actor, { name: "Mehran Motors" });

    const view = async (who: Member, type: "contact" | "account", id: string) => {
      clock.advance(60_000);
      await noteRecordView(db, who, { type, id }, { clock });
    };
    await view(actor, "contact", hina.id);
    await view(actor, "account", company.id);
    await view(actor, "contact", asad.id);
    await view(actor, "contact", hina.id); // again: moves to the top, not a second row
    // A teammate's view of something they can see too (companies are shared, task 5.2).
    await view(teammate, "account", company.id);

    expect(await listRecentlyViewed(db, actor, {})).toMatchObject([
      { type: "contact", id: hina.id, name: "Hina Baig" },
      { type: "contact", id: asad.id, name: "Asad" },
      { type: "account", id: company.id, name: "Mehran Motors" },
    ]);
    expect((await listRecentlyViewed(db, teammate, {})).map((r) => r.id)).toEqual([company.id]);

    await archiveContact(db, actor, { id: asad.id });
    expect((await listRecentlyViewed(db, actor, {})).map((r) => r.id)).toEqual([
      hina.id,
      company.id,
    ]);
    expect((await listRecentlyViewed(db, actor, { limit: 1 })).map((r) => r.id)).toEqual([hina.id]);
  });

  test("you can't note a view of a record in another workspace", async ({ db }) => {
    const { actor } = await setUp(db);
    const stranger = await setUp(db);
    const theirs = await createContact(db, stranger.actor, { firstName: "Private" });
    await expect(noteRecordView(db, actor, { type: "contact", id: theirs.id })).rejects.toThrow(
      NotFoundError,
    );
  });

  test("RLS: a person reads and writes only their own recently viewed rows", async ({ db }) => {
    const { actor, teammate } = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Hina" });
    await noteRecordView(db, actor, { type: "contact", id: contact.id });

    const seen = await withUser(db, teammate.userId, (tx) => tx.select().from(schema.recordViews));
    expect(seen).toEqual([]);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, teammate.userId, (as) =>
        as.insert(schema.recordViews).values({
          workspaceId: actor.workspaceId,
          userId: actor.userId,
          recordType: "contact",
          recordId: contact.id,
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
    const own = await withUser(db, actor.userId, (tx) => tx.select().from(schema.recordViews));
    expect(own).toHaveLength(1);
  });
});
