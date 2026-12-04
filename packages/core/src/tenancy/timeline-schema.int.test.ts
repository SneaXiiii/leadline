import { schema, withUser, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq, sql } from "drizzle-orm";
import { describe, expect } from "vitest";

const { contacts, interactions, outboxEvents, workspaces } = schema;

// Task 3.1: the timeline tables. Interactions are append-only and partitioned by month.

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  const [contact] = await db
    .insert(contacts)
    .values({ workspaceId, firstName: "Sara" })
    .returning({ id: contacts.id });
  if (!contact) throw new Error("no contact");
  return { workspaceId, userId: user.id, contactId: contact.id };
}

/** Logs a note as the user, through row-level security, and returns its key. */
async function logNote(
  db: Transaction,
  ws: { workspaceId: string; userId: string; contactId: string },
) {
  const occurredAt = new Date("2026-11-15T10:00:00Z");
  const [row] = await withUser(db, ws.userId, (tx) =>
    tx
      .insert(interactions)
      .values({
        workspaceId: ws.workspaceId,
        type: "note",
        body: "Asked for a quote",
        contactId: ws.contactId,
        occurredAt,
        createdBy: ws.userId,
        updatedBy: ws.userId,
      })
      .returning({ id: interactions.id, occurredAt: interactions.occurredAt }),
  );
  if (!row) throw new Error("no interaction");
  return row;
}

describe("timeline schema (task 3.1)", () => {
  test("an interaction can't be updated or deleted by the app role", async ({ db }) => {
    const ws = await setUp(db);
    const note = await logNote(db, ws);

    const updated = await rejectedBy(db, (tx) =>
      withUser(tx, ws.userId, (inner) =>
        inner.update(interactions).set({ body: "Changed" }).where(eq(interactions.id, note.id)),
      ),
    );
    expect(updated).toMatch(/permission denied/);
    const deleted = await rejectedBy(db, (tx) =>
      withUser(tx, ws.userId, (inner) =>
        inner.delete(interactions).where(eq(interactions.id, note.id)),
      ),
    );
    expect(deleted).toMatch(/permission denied/);

    // Not even the table owner changes history: the trigger refuses it too.
    const asOwner = await rejectedBy(db, (tx) =>
      tx.update(interactions).set({ body: "Changed" }).where(eq(interactions.id, note.id)),
    );
    expect(asOwner).toMatch(/can't be changed or deleted/);
    const ownerDelete = await rejectedBy(db, (tx) =>
      tx.delete(interactions).where(eq(interactions.id, note.id)),
    );
    expect(ownerDelete).toMatch(/can't be changed or deleted/);

    const [still] = await db.select().from(interactions).where(eq(interactions.id, note.id));
    expect(still?.body).toBe("Asked for a quote");
  });

  test("entries land in their month's partition, and search text is indexed", async ({ db }) => {
    const ws = await setUp(db);
    const note = await logNote(db, ws);
    const [row] = await db.execute<{ partition: string; matches: boolean }>(sql`
      select tableoid::regclass::text as partition,
             search_vector @@ to_tsquery('simple', 'quote') as matches
      from public.interactions where id = ${note.id}`);
    expect(row).toEqual({
      partition: "interaction_partitions.interactions_2026_11",
      matches: true,
    });
  });

  test("other workspaces' timelines are invisible; partitions can't be reached directly", async ({
    db,
  }) => {
    const ws = await setUp(db);
    await logNote(db, ws);
    const other = await setUp(db);
    const seen = await withUser(db, other.userId, (tx) => tx.select().from(interactions));
    expect(seen).toEqual([]);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, ws.userId, (inner) =>
        inner.execute(sql`select * from interaction_partitions.interactions_2026_11`),
      ),
    );
    expect(refused).toMatch(/permission denied/);
    // Writing into someone else's workspace is refused.
    const planted = await rejectedBy(db, (tx) =>
      withUser(tx, other.userId, (inner) =>
        inner.insert(interactions).values({
          workspaceId: ws.workspaceId,
          type: "note",
          contactId: ws.contactId,
          createdBy: other.userId,
        }),
      ),
    );
    expect(planted).toMatch(/row-level security|violates/);
  });

  test("an entry must be about a record; a call outcome only goes on calls", async ({ db }) => {
    const ws = await setUp(db);
    const orphan = await rejectedBy(db, (tx) =>
      tx.insert(interactions).values({ workspaceId: ws.workspaceId, type: "note" }),
    );
    expect(orphan).toMatch(/interactions_is_about_something/);
    const misplaced = await rejectedBy(db, (tx) =>
      tx.insert(interactions).values({
        workspaceId: ws.workspaceId,
        type: "note",
        contactId: ws.contactId,
        callOutcome: "busy",
      }),
    );
    expect(misplaced).toMatch(/interactions_call_fields_only_on_calls/);
  });

  test("the outbox takes events from people but only the relay reads it", async ({ db }) => {
    const ws = await setUp(db);
    await withUser(db, ws.userId, (tx) =>
      tx.insert(outboxEvents).values({
        workspaceId: ws.workspaceId,
        topic: "interaction.logged",
        createdBy: ws.userId,
      }),
    );
    const read = await rejectedBy(db, (tx) =>
      withUser(tx, ws.userId, (inner) => inner.select().from(outboxEvents)),
    );
    expect(read).toMatch(/permission denied/);
    expect(await db.$count(outboxEvents, eq(outboxEvents.workspaceId, ws.workspaceId))).toBe(1);
  });

  test("deleting a workspace still removes its timeline", async ({ db }) => {
    const ws = await setUp(db);
    await logNote(db, ws);
    await db.delete(workspaces).where(eq(workspaces.id, ws.workspaceId));
    expect(await db.$count(interactions, eq(interactions.workspaceId, ws.workspaceId))).toBe(0);
  });
});
