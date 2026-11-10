import { count, eq, isNull, sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { schema } from "@/db";
import { test } from "@/test/db";
import { dataDigest, seed, SEED_STATUSES } from "./seed";

const { leads, memberships, users, tasks, activities } = schema;
const small = { leads: 400, reps: 3 };

describe("seed", () => {
  test("gives exactly the same data every time", async ({ db }) => {
    await seed(db, small);
    const first = await dataDigest(db);
    await seed(db, small);
    expect(await dataDigest(db)).toBe(first);

    await seed(db, { ...small, seed: 2 });
    expect(await dataDigest(db)).not.toBe(first);
  });

  test("creates an admin, a manager and the requested reps", async ({ db }) => {
    const result = await seed(db, small);
    const people = await db
      .select({ email: users.email, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .orderBy(users.email);
    expect(people).toEqual([
      { email: "admin@leadline.test", role: "admin" },
      { email: "manager@leadline.test", role: "manager" },
      { email: "rep1@leadline.test", role: "rep" },
      { email: "rep2@leadline.test", role: "rep" },
      { email: "rep3@leadline.test", role: "rep" },
    ]);
    expect(result).toMatchObject({ users: 6, leads: 400 });

    const everyone = await db.select({ email: users.email }).from(users);
    expect(everyone.map((user) => user.email)).toContain("newcomer@leadline.test");
  });

  test("creates the requested leads, with the awkward cases the app must handle", async ({
    db,
  }) => {
    await seed(db, small);
    const [{ total }] = await db.select({ total: count() }).from(leads);
    expect(total).toBe(400);

    const statuses = await db.selectDistinct({ status: leads.status }).from(leads);
    expect(statuses.map((row) => row.status).sort()).toEqual([...SEED_STATUSES].sort());

    const [{ noPhone }] = await db
      .select({ noPhone: count() })
      .from(leads)
      .where(isNull(leads.phone));
    const [{ unassigned }] = await db
      .select({ unassigned: count() })
      .from(leads)
      .where(isNull(leads.ownerId));
    expect(noPhone).toBeGreaterThan(0);
    expect(unassigned).toBeGreaterThan(0);

    const [{ duplicatePhones }] = await db.execute<{ duplicatePhones: number }>(
      sql`select count(*)::int as "duplicatePhones" from
          (select phone from leads where phone is not null group by phone having count(*) > 1) d`,
    );
    const [{ duplicateEmails }] = await db.execute<{ duplicateEmails: number }>(
      sql`select count(*)::int as "duplicateEmails" from
          (select email from leads where email is not null group by email having count(*) > 1) d`,
    );
    expect(duplicatePhones).toBeGreaterThan(0);
    expect(duplicateEmails).toBeGreaterThan(0);
  });

  test("gives worked leads a history and some open callbacks", async ({ db }) => {
    const result = await seed(db, small);
    const types = await db.selectDistinct({ type: activities.type }).from(activities);
    expect(types.map((row) => row.type).sort()).toEqual([
      "call",
      "import",
      "note",
      "status_change",
    ]);
    expect(result.notes).toBeGreaterThan(0);

    const callbacks = await db.select().from(tasks).where(eq(tasks.kind, "callback"));
    expect(callbacks.length).toBeGreaterThan(0);

    const [{ untouchedButContacted }] = await db.execute<{ untouchedButContacted: number }>(
      sql`select count(*)::int as "untouchedButContacted" from leads
          where (status = 'New') <> (last_contacted_at is null)`,
    );
    expect(untouchedButContacted).toBe(0);
  });
});
