import { createWorkspaceDefaults, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { FakeClock } from "../providers/clock.ts";
import { createAccount } from "../records/accounts.ts";
import { createContact } from "../records/contacts.ts";
import { findMember } from "../workspaces/membership.ts";
import { logActivity } from "./log-activity.ts";
import { listTimeline } from "./timeline.ts";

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

describe("timeline reader (task 3.3)", () => {
  test("newest first, with the author, paged, and rolled up to the company", async ({ db }) => {
    const { actor, company, contact } = await setUp(db);
    const record = { type: "contact", id: contact.id } as const;
    for (const [type, day] of [
      ["call", "01"],
      ["email", "03"],
      ["note", "02"],
    ] as const) {
      await logActivity(
        db,
        actor,
        { type, record, body: `${type} body`, occurredAt: `2026-12-${day}T09:00:00Z` },
        { clock },
      );
    }
    const first = await listTimeline(db, actor, { record, limit: 2 });
    expect(first.entries.map((e) => e.type)).toEqual(["email", "note"]);
    expect(first.entries[0]).toMatchObject({
      author: "Test User",
      attachments: [],
      transcript: null,
    });
    const second = await listTimeline(db, actor, {
      record,
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.entries.map((e) => e.type)).toEqual(["call"]);
    expect(second.nextCursor).toBeNull();

    const companyTimeline = await listTimeline(db, actor, {
      record: { type: "account", id: company.id },
    });
    expect(companyTimeline.entries).toHaveLength(3);
  });

  test("another workspace's timeline is empty to you", async ({ db }) => {
    const { actor, contact } = await setUp(db);
    const record = { type: "contact", id: contact.id } as const;
    await logActivity(db, actor, { type: "email", record }, { clock });
    const other = await setUp(db);
    expect((await listTimeline(db, other.actor, { record })).entries).toEqual([]);
  });
});
