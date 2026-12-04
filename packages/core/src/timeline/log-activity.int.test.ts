import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ValidationError } from "../errors.ts";
import { FakeClock } from "../providers/clock.ts";
import { createContact } from "../records/contacts.ts";
import { createAccount } from "../records/accounts.ts";
import { createDeal } from "../records/deals.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { logActivity } from "./log-activity.ts";

const { accounts, contacts, interactions, outboxEvents } = schema;
const clock = new FakeClock("2026-12-04T10:00:00Z");

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  const company = await createAccount(db, actor, { name: "Indus Traders" });
  const contact = await createContact(db, actor, { firstName: "Sara", accountId: company.id });
  return { actor, company, contact };
}

const lastContacted = async (db: Transaction, id: string) =>
  (
    await db
      .select({ at: contacts.lastContactedAt, type: contacts.lastInteractionType })
      .from(contacts)
      .where(eq(contacts.id, id))
  )[0];

const counts = async (db: Transaction, actor: Member) => ({
  interactions: await db.$count(interactions, eq(interactions.workspaceId, actor.workspaceId)),
  events: await db.$count(outboxEvents, eq(outboxEvents.workspaceId, actor.workspaceId)),
});

describe("activity service (task 3.2)", () => {
  test("one call writes the entry, moves last-contacted and adds an outbox event", async ({
    db,
  }) => {
    const { actor, company, contact } = await setUp(db);
    const deal = await createDeal(db, actor, {
      name: "Fleet",
      contactId: contact.id,
      accountId: company.id,
    });
    const call = await logActivity(
      db,
      actor,
      {
        type: "call",
        record: { type: "deal", id: deal.id },
        direction: "outbound",
        callOutcome: "connected",
        durationSeconds: 240,
        body: "Agreed on delivery dates",
      },
      { clock },
    );
    expect(call.occurredAt.toISOString()).toBe("2026-12-04T10:00:00.000Z");

    const [entry] = await db.select().from(interactions).where(eq(interactions.id, call.id));
    // Filed under the deal, its contact and its company.
    expect(entry).toMatchObject({
      type: "call",
      dealId: deal.id,
      contactId: contact.id,
      accountId: company.id,
      callOutcome: "connected",
      durationSeconds: 240,
      createdBy: actor.userId,
    });
    expect(await lastContacted(db, contact.id)).toEqual({ at: call.occurredAt, type: "call" });
    const [account] = await db
      .select({ at: accounts.lastContactedAt })
      .from(accounts)
      .where(eq(accounts.id, company.id));
    expect(account?.at).toEqual(call.occurredAt);

    const [event] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.workspaceId, actor.workspaceId));
    expect(event).toMatchObject({
      topic: "interaction.logged",
      payload: { interactionId: call.id, type: "call", contactId: contact.id },
      processedAt: null,
    });
  });

  test("a failure part-way leaves nothing behind", async ({ db }) => {
    const { actor, contact } = await setUp(db);
    const failing = {
      clock,
      // Fails after the entry is written and last-contacted has moved.
      publish: () => Promise.reject(new Error("outbox unavailable")),
    };
    await expect(
      logActivity(
        db,
        actor,
        { type: "call", record: { type: "contact", id: contact.id }, callOutcome: "busy" },
        failing,
      ),
    ).rejects.toThrow("outbox unavailable");
    expect(await counts(db, actor)).toEqual({ interactions: 0, events: 0 });
    expect(await lastContacted(db, contact.id)).toEqual({ at: null, type: null });
  });

  test("notes don't count as contact; older entries don't move it backwards", async ({ db }) => {
    const { actor, contact } = await setUp(db);
    const record = { type: "contact", id: contact.id } as const;
    await logActivity(db, actor, { type: "note", record, body: "Prefers mornings" }, { clock });
    expect(await lastContacted(db, contact.id)).toEqual({ at: null, type: null });

    await logActivity(db, actor, { type: "email", record }, { clock });
    await logActivity(
      db,
      actor,
      { type: "meeting", record, occurredAt: "2026-11-01T09:00:00Z" },
      { clock },
    );
    expect(await lastContacted(db, contact.id)).toEqual({
      at: new Date("2026-12-04T10:00:00Z"),
      type: "email",
    });
    expect(await counts(db, actor)).toEqual({ interactions: 3, events: 3 });
  });

  test("bad entries are refused", async ({ db }) => {
    const { actor, company, contact } = await setUp(db);
    const record = { type: "contact", id: contact.id } as const;
    await expect(
      logActivity(
        db,
        actor,
        { type: "call", record, occurredAt: "2026-12-05T10:00:00Z" },
        { clock },
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      logActivity(db, actor, { type: "note", record, callOutcome: "busy", body: "x" }, { clock }),
    ).rejects.toThrow("Only calls have an outcome.");
    await expect(logActivity(db, actor, { type: "note", record }, { clock })).rejects.toThrow(
      "Write the note.",
    );

    // Someone else's company is out of reach.
    const other = await setUp(db);
    await expect(
      logActivity(
        db,
        other.actor,
        { type: "email", record: { type: "account", id: company.id } },
        { clock },
      ),
    ).rejects.toThrow(ValidationError);
    // So is an archived contact (archived directly: members can't archive).
    await db.update(contacts).set({ archivedAt: new Date() }).where(eq(contacts.id, contact.id));
    await expect(logActivity(db, actor, { type: "email", record }, { clock })).rejects.toThrow(
      ValidationError,
    );
  });
});
