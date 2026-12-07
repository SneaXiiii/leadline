import { connect, createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import {
  addMember,
  createUser,
  createWorkspace,
  createWorkspaceWithUser,
  testDatabaseUrl,
} from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq, sql } from "drizzle-orm";
import { describe, expect, test as plainTest } from "vitest";
import { FakeClock } from "../providers/clock.ts";
import { createLead } from "../records/leads.ts";
import { logActivity } from "../timeline/log-activity.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { CLAIM_IDLE_MS, claimFor, nextLead, releaseClaim } from "./claims.ts";

// Task 5.6: the "Next lead" call queue.

const MINUTE = 60_000;

describe("next lead, many people at once (task 5.6)", () => {
  // The acceptance check needs real concurrency: 20 connections, each its own transaction, on
  // data that is committed. It makes its own workspace and deletes it afterwards.
  plainTest(
    "20 parallel requests get 20 different leads",
    async () => {
      const { db, close } = connect(testDatabaseUrl(), { max: 20 });
      const userIds: string[] = [];
      let workspaceId = "";
      try {
        const callers = await db.transaction(async (tx) => {
          ({ id: workspaceId } = await createWorkspace(tx));
          const people: Member[] = [];
          for (let i = 0; i < 20; i++) {
            const user = await createUser(tx);
            userIds.push(user.id);
            await addMember(tx, workspaceId, user.id, "admin");
            const member = await findMember(tx, user.id);
            if (!member) throw new Error("no member");
            people.push(member);
          }
          await createWorkspaceDefaults(tx, workspaceId, people[0]?.userId ?? "");
          return people;
        });
        const [first] = callers;
        if (!first) throw new Error("no callers");
        for (let i = 0; i < 25; i++)
          await createLead(db, first, { firstName: `Lead ${String(i)}` });

        const claims = await Promise.all(callers.map((who) => nextLead(db, who)));

        const leadIds = claims.map((c) => c?.leadId);
        expect(leadIds.every(Boolean)).toBe(true);
        expect(new Set(leadIds).size).toBe(20);
        const stored = await db
          .select({ leadId: schema.callClaims.leadId, userId: schema.callClaims.userId })
          .from(schema.callClaims)
          .where(eq(schema.callClaims.workspaceId, workspaceId));
        expect(stored).toHaveLength(20);
        expect(new Set(stored.map((s) => s.userId)).size).toBe(20);
      } finally {
        if (workspaceId) {
          await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
        }
        for (const id of userIds) await db.execute(sql`delete from auth.users where id = ${id}`);
        await close();
      }
    },
    60_000,
  );
});

async function setUp(db: Transaction, role: "admin" | "member" = "admin") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const join = async () => {
    const person = await createUser(db);
    await addMember(db, workspaceId, person.id, role);
    const member = await findMember(db, person.id);
    if (!member) throw new Error("no member");
    return member;
  };
  const admin = await findMember(db, user.id);
  if (!admin) throw new Error("no member");
  return { admin, ali: await join(), sara: await join() };
}

describe("claims (task 5.6)", () => {
  test("a claim runs out after idle time; activity keeps it", async ({ db }) => {
    const { admin, ali, sara } = await setUp(db);
    const first = await createLead(db, admin, { firstName: "Amna" });
    const second = await createLead(db, admin, { firstName: "Bilal" });
    const clock = new FakeClock("2026-12-07T09:00:00Z");
    const deps = { clock };

    expect(await nextLead(db, ali, deps)).toMatchObject({ leadId: first.id });
    clock.advance(MINUTE);
    expect(await nextLead(db, sara, deps)).toMatchObject({ leadId: second.id });
    expect(await claimFor(db, sara, { leadId: first.id }, deps)).toMatchObject({
      userId: ali.userId,
      mine: false,
    });

    // Ali logs a call 10 minutes in, so his claim lasts until 15 minutes after that.
    clock.set("2026-12-07T09:10:00Z");
    await logActivity(
      db,
      ali,
      { record: { type: "lead", id: first.id }, type: "call", body: "No answer" },
      deps,
    );
    // Without that call his claim would have run out at 09:15.
    clock.set("2026-12-07T09:20:00Z");
    expect(await claimFor(db, sara, { leadId: first.id }, deps)).toMatchObject({
      userId: ali.userId,
    });

    // Idle past that, the claim runs out: Sara's next press (moving on from her own lead) takes
    // it over.
    clock.set(new Date(Date.parse("2026-12-07T09:10:00Z") + CLAIM_IDLE_MS + MINUTE));
    expect(await claimFor(db, sara, { leadId: first.id }, deps)).toBeNull();
    expect(await nextLead(db, sara, deps)).toMatchObject({ leadId: first.id });
    expect(await claimFor(db, ali, { leadId: first.id }, deps)).toMatchObject({
      userId: sara.userId,
      name: sara.fullName,
    });
  });

  test("next releases the previous lead; never-called leads come first", async ({ db }) => {
    const { admin, ali } = await setUp(db);
    const called = await createLead(db, admin, { firstName: "Called" });
    const fresh = await createLead(db, admin, { firstName: "Fresh" });
    await createLead(db, admin, { firstName: "Done", status: "qualified" });
    await logActivity(db, admin, {
      record: { type: "lead", id: called.id },
      type: "call",
      body: "Spoke briefly",
    });

    expect(await nextLead(db, ali)).toMatchObject({ leadId: fresh.id });
    expect(await nextLead(db, ali)).toMatchObject({ leadId: called.id });
    expect(await claimFor(db, ali, { leadId: fresh.id })).toBeNull();
    // A qualified lead is done with the queue.
    expect(await nextLead(db, ali)).toMatchObject({ leadId: fresh.id });
    await releaseClaim(db, ali, { leadId: fresh.id });
    expect(await claimFor(db, ali, { leadId: fresh.id })).toBeNull();
  });

  test("the queue holds only leads the person can see; claims are their own", async ({ db }) => {
    const { ali, sara } = await setUp(db, "member");
    const lead = await createLead(db, ali, { firstName: "Alina" });
    // Sara (a member) can't see Ali's lead, so the queue has nothing for her.
    expect(await nextLead(db, sara)).toBeNull();
    expect(await nextLead(db, ali)).toMatchObject({ leadId: lead.id });

    // She can see that it's being called, but not release or take Ali's claim.
    await releaseClaim(db, sara, { leadId: lead.id });
    expect(await claimFor(db, ali, { leadId: lead.id })).toMatchObject({ mine: true });
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, sara.userId, (inner) =>
        inner
          .update(schema.callClaims)
          .set({ userId: sara.userId })
          .where(eq(schema.callClaims.leadId, lead.id)),
      ),
    );
    expect(refused).toMatch(/row-level security/);
  });
});
