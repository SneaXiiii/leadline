import { createWorkspaceDefaults, withUser, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createAccount } from "../records/accounts.ts";
import { createLead } from "../records/leads.ts";
import { findMember, type Member } from "../workspaces/membership.ts";

// Task 5.5: "who's viewing" runs on a private Realtime channel per record. Realtime asks
// Postgres whether a person may join (select) and announce themselves (insert) on a channel, as
// that person, with the channel name in `realtime.topic`. These run the same checks.

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const join = async () => {
    const person = await createUser(db);
    await addMember(db, workspaceId, person.id, "member");
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    return member;
  };
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  return { admin, ali: await join(), sara: await join() };
}

/** Whether `who` may announce themselves on `topic`, as Realtime asks it. */
async function maySend(db: Transaction, who: Member, topic: string): Promise<boolean> {
  try {
    await withUser(db, who.userId, async (tx) => {
      await tx.execute(sql`select set_config('realtime.topic', ${topic}, true)`);
      await tx.execute(sql`
        insert into realtime.messages (topic, extension, private, payload)
        values (${topic}, 'presence', true, '{}'::jsonb)`);
      // Leave nothing behind: undo the row without ending the test's transaction.
      throw new Rollback();
    });
  } catch (error) {
    if (error instanceof Rollback) return true;
    if (String((error as { cause?: unknown }).cause ?? error).includes("row-level security")) {
      return false;
    }
    throw error;
  }
  return true;
}
class Rollback extends Error {}

const sees = (db: Transaction, who: Member, topic: string) =>
  withUser(db, who.userId, async (tx) => {
    const [row] = await tx.execute<{ ok: boolean }>(sql`select app.sees_topic(${topic}) as ok`);
    return row?.ok ?? false;
  });

describe("record presence channels (task 5.5)", () => {
  test("only people who can see the record join its channel", async ({ db }) => {
    const { admin, ali, sara } = await setUp(db);
    const lead = await createLead(db, ali, { firstName: "Alina" });
    const topic = `record:lead:${lead.id}`;

    expect(await sees(db, ali, topic)).toBe(true);
    expect(await sees(db, admin, topic)).toBe(true);
    // Sara can't see Ali's lead (task 5.2), so she can't learn who's viewing it either.
    expect(await sees(db, sara, topic)).toBe(false);

    expect(await maySend(db, ali, topic)).toBe(true);
    expect(await maySend(db, sara, topic)).toBe(false);

    // Companies are shared, so everyone may join a company's channel.
    const company = await createAccount(db, sara, { name: "Sadia Textiles" });
    expect(await sees(db, ali, `record:account:${company.id}`)).toBe(true);
  });

  test("other channel names are refused", async ({ db }) => {
    const { ali } = await setUp(db);
    const lead = await createLead(db, ali, { firstName: "Alina" });
    for (const topic of [
      `record:contact:${lead.id}`,
      `record:lead:${lead.id}:extra`,
      "record:lead:not-a-uuid",
      `lead:${lead.id}`,
      "",
    ]) {
      expect(await sees(db, ali, topic), topic).toBe(false);
    }
  });
});
