import { faker } from "@faker-js/faker";
import { asc, eq, isNotNull, and } from "drizzle-orm";
import { v7 } from "uuid";
import type { Db } from "../client.ts";
import { accounts, contacts, tasks } from "../schema.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Fixed, so titles and links are the same every run; only the times follow the clock.
const RANDOM_SEED = 20261205;

/** Rounds down to the quarter hour, so seeded times look like times people pick. */
const quarter = (ms: number) => new Date(Math.floor(ms / (15 * 60_000)) * 15 * 60_000);

/**
 * A few open tasks and callbacks for each seeded person, timed around `now` (the seed run) so the
 * dashboard has something to show: two tasks in the next few hours (later today unless the seed
 * runs late at night), two missed callbacks and one task
 * next week. Each callback is with a different contact, so no slots overlap.
 */
export async function seedTasks(
  db: Db,
  workspaceId: string,
  userIds: readonly string[],
  now: Date,
  timezone = "Asia/Karachi",
): Promise<void> {
  faker.seed(RANDOM_SEED);
  // Each person's tasks are with contacts they own, so they can open them (task 5.2).
  const people = await db
    .select({
      id: contacts.id,
      ownerId: contacts.ownerId,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      accountId: contacts.accountId,
      company: accounts.name,
    })
    .from(contacts)
    .innerJoin(accounts, eq(accounts.id, contacts.accountId))
    .where(and(eq(contacts.workspaceId, workspaceId), isNotNull(contacts.accountId)))
    .orderBy(asc(contacts.id));

  const t = now.getTime();
  const rows = userIds.flatMap((userId) => {
    const mine = people.filter((p) => p.ownerId === userId).slice(0, 4);
    const [a, b, c, d] = mine;
    if (!a || !b || !c || !d) throw new Error("seed needs more contacts with companies");
    const base = {
      workspaceId,
      timezone,
      assignedTo: userId,
      createdBy: userId,
      updatedBy: userId,
      createdAt: now,
      updatedAt: now,
    };
    const about = (p: typeof a) => ({ contactId: p.id, accountId: p.accountId });
    const name = (p: typeof a) => `${p.firstName} ${p.lastName}`.trim();
    const task = (title: string, due: Date, p: typeof a) => ({
      ...base,
      ...about(p),
      id: v7(),
      kind: "task" as const,
      title,
      dueAt: due,
    });
    const callback = (due: Date, p: typeof a) => ({
      ...base,
      ...about(p),
      id: v7(),
      kind: "callback" as const,
      title: `Call back ${name(p)}`,
      dueAt: due,
      endsAt: new Date(due.getTime() + 15 * 60_000),
    });
    return [
      task(`Send the price list to ${a.company}`, quarter(t + HOUR + 15 * 60_000), a),
      task(`Follow up on ${b.company}'s order`, quarter(t + 2 * HOUR + 15 * 60_000), b),
      callback(quarter(t - DAY), c),
      callback(quarter(t - 2 * DAY + faker.number.int({ min: 0, max: 3 }) * HOUR), d),
      task(`Check in with ${name(a)}`, quarter(t + 7 * DAY), a),
    ];
  });
  await db.insert(tasks).values(rows);
}
