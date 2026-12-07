import { createWorkspaceDefaults, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { ValidationError } from "../errors.ts";
import { archiveContact, createContact } from "../records/contacts.ts";
import { createAccount } from "../records/accounts.ts";
import { createCase } from "../records/cases.ts";
import { createDeal } from "../records/deals.ts";
import { createFieldDefinition } from "../custom-fields/definitions.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { listFilterOptions, listRecords, type ListPage } from "./list.ts";

async function actorIn(db: Transaction): Promise<Member> {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "manager");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

/** Every row of a list, page by page. */
async function allPages(db: Transaction, actor: Member, query: Record<string, unknown>) {
  const ids: string[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page: ListPage = await listRecords(db, actor, { ...query, limit: 7, cursor });
    ids.push(...page.rows.map((r) => r.id));
    cursor = page.nextCursor ?? undefined;
    pages += 1;
  } while (cursor && pages < 100);
  return ids;
}

const people = [
  ["Sara", "Khan", "lead", "0300 1111111"],
  ["Ali", "Khan", "customer", "0321 2222222"],
  ["Hina", "Raza", "prospect", null],
  ["Omar", "Ahmed", "lead", "call after 5pm"],
  ["Zara", "Ahmed", "customer", "0333 4444444"],
] as const;

async function contactsIn(db: Transaction, actor: Member, copies = 5) {
  for (let i = 0; i < copies; i++) {
    for (const [firstName, lastName, lifecycleStage, phone] of people) {
      // Same names repeat, so sorts have ties that only the id breaks.
      await createContact(db, actor, {
        firstName,
        lastName,
        lifecycleStage,
        phone,
        email: `${firstName}.${i}@example.test`,
      });
    }
  }
}

describe("list views", () => {
  test("paging visits every record exactly once, in order, for every sort", async ({ db }) => {
    const actor = await actorIn(db);
    await contactsIn(db, actor);
    const { sorts } = await listFilterOptions(db, actor, { type: "contact" });

    for (const field of sorts) {
      for (const dir of ["asc", "desc"] as const) {
        const query = { type: "contact", sort: { field, dir } };
        const paged = await allPages(db, actor, query);
        const whole = (await listRecords(db, actor, { ...query, limit: 200 })).rows.map(
          (r) => r.id,
        );
        expect(paged, `${field} ${dir}`).toEqual(whole);
        expect(new Set(paged).size).toBe(25);
      }
    }
  });

  test("the first page carries the total; later pages don't", async ({ db }) => {
    const actor = await actorIn(db);
    await contactsIn(db, actor, 2);
    const first = await listRecords(db, actor, { type: "contact", limit: 4 });
    expect(first.total).toBe(10);
    expect(first.rows).toHaveLength(4);
    const second = await listRecords(db, actor, {
      type: "contact",
      limit: 4,
      cursor: first.nextCursor,
    });
    expect(second.total).toBeNull();
  });

  test("search matches names, emails and phone digits as people type them", async ({ db }) => {
    const actor = await actorIn(db);
    await contactsIn(db, actor, 1);
    const names = async (q: string) =>
      (await listRecords(db, actor, { type: "contact", q })).rows.map((r) => r.name);
    expect(await names("khan")).toEqual(["Ali Khan", "Sara Khan"]);
    expect(await names("hina.0@")).toEqual(["Hina Raza"]);
    expect(await names("0333 444")).toEqual(["Zara Ahmed"]);
    expect(await names("%")).toEqual([]); // wildcards are literal
  });

  test("filters combine: OR within a filter, AND across filters", async ({ db }) => {
    const actor = await actorIn(db);
    await contactsIn(db, actor, 1);
    const names = async (filters: Record<string, string[]>) =>
      (
        await listRecords(db, actor, {
          type: "contact",
          filters,
          sort: { field: "name", dir: "asc" },
        })
      ).rows.map((r) => r.name);
    expect(await names({ stage: ["customer"] })).toEqual(["Zara Ahmed", "Ali Khan"]);
    expect(await names({ stage: ["lead", "prospect"] })).toEqual([
      "Omar Ahmed",
      "Sara Khan",
      "Hina Raza",
    ]);
    expect(await names({ stage: ["lead"], phone: ["invalid"] })).toEqual(["Omar Ahmed"]);
    expect(await names({ phone: ["missing"] })).toEqual(["Hina Raza"]);
  });

  test("archived records and other workspaces stay out", async ({ db }) => {
    const actor = await actorIn(db);
    const other = await actorIn(db);
    const gone = await createContact(db, actor, { firstName: "Gone" });
    await createContact(db, actor, { firstName: "Kept" });
    await createContact(db, other, { firstName: "Theirs" });
    await archiveContact(db, actor, { id: gone.id });
    const page = await listRecords(db, actor, { type: "contact" });
    expect(page.rows.map((r) => r.name)).toEqual(["Kept"]);
    expect(page.total).toBe(1);
  });

  test("deals and cases list with their stage, status and filters", async ({ db }) => {
    const actor = await actorIn(db);
    const account = await createAccount(db, actor, { name: "Acme" });
    await createDeal(db, actor, { name: "Pilot", accountId: account.id, amountMinor: 100 });
    await createCase(db, actor, { subject: "Late", accountId: account.id });

    const deals = await listRecords(db, actor, { type: "deal", filters: { state: ["open"] } });
    expect(deals.rows).toMatchObject([
      { name: "Pilot", company: "Acme", stage: "New", state: "open" },
    ]);
    const won = await listRecords(db, actor, { type: "deal", filters: { state: ["won"] } });
    expect(won.rows).toEqual([]);

    const { filters } = await listFilterOptions(db, actor, { type: "case" });
    const open = filters.find((f) => f.key === "status")?.options.find((o) => o.label === "Open");
    const cases = await listRecords(db, actor, {
      type: "case",
      filters: { status: [open?.value ?? ""] },
    });
    expect(cases.rows).toMatchObject([{ subject: "Late", status: "Open", priority: "Normal" }]);
  });

  test("bad filters and stale cursors are refused clearly", async ({ db }) => {
    const actor = await actorIn(db);
    await expect(
      listRecords(db, actor, { type: "contact", filters: { nope: ["x"] } }),
    ).rejects.toThrow(ValidationError);
    await expect(listRecords(db, actor, { type: "contact", cursor: "garbage" })).rejects.toThrow(
      "That page link is no longer valid",
    );
  });

  test("custom fields: values come with each row; picklists and yes/no filter", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const actor = await findMember(db, user.id);
    if (!actor) throw new Error("no member");
    const admin = actor;
    await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "Tier",
      type: "picklist",
      options: ["Gold", "Silver"],
    });
    await createFieldDefinition(db, admin, {
      recordType: "contact",
      label: "VIP",
      type: "boolean",
    });
    await createFieldDefinition(db, admin, { recordType: "contact", label: "Notes", type: "text" });
    await createContact(db, actor, { firstName: "A", customFields: { tier: "Gold", vip: true } });
    await createContact(db, actor, { firstName: "B", customFields: { tier: "Silver" } });
    await createContact(db, actor, { firstName: "C" });

    const options = await listFilterOptions(db, actor, { type: "contact" });
    expect(options.filters.map((f) => f.key)).toEqual([
      "owner",
      "stage",
      "phone",
      "cf.tier",
      "cf.vip",
    ]);

    const gold = await listRecords(db, actor, {
      type: "contact",
      filters: { "cf.tier": ["Gold"] },
    });
    expect(gold.rows.map((r) => r.name)).toEqual(["A"]);
    expect(gold.rows[0]?.customFields).toEqual({ tier: "Gold", vip: true });
    const either = await listRecords(db, actor, {
      type: "contact",
      filters: { "cf.tier": ["Gold", "Silver"] },
    });
    expect(either.total).toBe(2);
    const vip = await listRecords(db, actor, { type: "contact", filters: { "cf.vip": ["true"] } });
    expect(vip.total).toBe(1);
    await expect(
      listRecords(db, actor, { type: "contact", filters: { "cf.notes": ["x"] } }),
    ).rejects.toThrow(ValidationError);
  });
});
