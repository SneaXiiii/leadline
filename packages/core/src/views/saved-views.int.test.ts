import { schema, withUser, type MembershipRole, type Transaction } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ZodError } from "zod";
import { ConflictError, NotFoundError } from "../errors.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { cleanViewQuery, deleteView, listSavedViews, saveView } from "./saved-views.ts";

const { savedViews } = schema;

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

/** Two people in one workspace. */
async function setUp(db: Transaction, role: MembershipRole = "member") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, role);
  const other = await createUser(db);
  await addMember(db, workspaceId, other.id, "member");
  return { me: await memberOf(db, user.id), teammate: await memberOf(db, other.id) };
}

describe("saved views (task 2.5)", () => {
  test("a member saves a view and gets it back for that list only", async ({ db }) => {
    const { me } = await setUp(db);
    const saved = await saveView(db, me, {
      type: "contact",
      name: "  Customers in Lahore ",
      query: "?stage=customer&q=lahore&sort=name.asc&view=old&cursor=x",
    });
    expect(saved.name).toBe("Customers in Lahore");
    expect(saved.query).toBe("stage=customer&q=lahore&sort=name.asc");

    await saveView(db, me, { type: "contact", name: "all leads", query: "stage=lead" });
    await saveView(db, me, { type: "deal", name: "Open deals", query: "stage=open" });

    const contactViews = await listSavedViews(db, me, { type: "contact" });
    expect(contactViews.map((v) => v.name)).toEqual(["all leads", "Customers in Lahore"]);
    expect(await listSavedViews(db, me, { type: "deal" })).toHaveLength(1);
  });

  test("names are unique per person and list, ignoring case", async ({ db }) => {
    const { me, teammate } = await setUp(db);
    await saveView(db, me, { type: "contact", name: "Hot", query: "" });
    await expect(saveView(db, me, { type: "contact", name: "HOT", query: "" })).rejects.toThrow(
      ConflictError,
    );
    // The same name is fine on another list, or for someone else.
    await saveView(db, me, { type: "lead", name: "Hot", query: "" });
    await saveView(db, teammate, { type: "contact", name: "Hot", query: "" });
  });

  test("blank or overlong names and queries are refused", async ({ db }) => {
    const { me } = await setUp(db);
    await expect(saveView(db, me, { type: "contact", name: "  ", query: "" })).rejects.toThrow(
      "Give the view a name.",
    );
    await expect(
      saveView(db, me, { type: "contact", name: "x".repeat(81), query: "" }),
    ).rejects.toThrow(ZodError);
    await expect(
      saveView(db, me, { type: "contact", name: "Big", query: `q=${"x".repeat(2000)}` }),
    ).rejects.toThrow(ZodError);
  });

  test("views are personal: teammates neither see nor delete them", async ({ db }) => {
    const { me, teammate } = await setUp(db, "admin");
    const mine = await saveView(db, me, { type: "contact", name: "Mine", query: "q=a" });

    expect(await listSavedViews(db, teammate, { type: "contact" })).toEqual([]);
    await expect(deleteView(db, teammate, { id: mine.id })).rejects.toThrow(NotFoundError);

    // Row-level security holds even without the services' filters.
    const seen = await withUser(db, teammate.userId, (tx) => tx.select().from(savedViews));
    expect(seen).toEqual([]);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, teammate.userId, (inner) =>
        inner.insert(savedViews).values({
          workspaceId: me.workspaceId,
          userId: me.userId,
          recordType: "contact",
          name: "Planted",
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
  });

  test("a person can't save views into another workspace", async ({ db }) => {
    const { me } = await setUp(db);
    const elsewhere = await createWorkspaceWithUser(db, "admin");
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, me.userId, (inner) =>
        inner.insert(savedViews).values({
          workspaceId: elsewhere.workspaceId,
          userId: me.userId,
          recordType: "contact",
          name: "Sneaky",
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
  });

  test("deleting removes the view", async ({ db }) => {
    const { me } = await setUp(db);
    const view = await saveView(db, me, { type: "case", name: "Urgent", query: "priority=urgent" });
    await deleteView(db, me, { id: view.id });
    expect(await listSavedViews(db, me, { type: "case" })).toEqual([]);
    expect(await db.select().from(savedViews).where(eq(savedViews.id, view.id))).toEqual([]);
  });
});

describe("cleanViewQuery", () => {
  test.each([
    ["", ""],
    ["?q=a%20b", "q=a+b"],
    ["view=1&stage=lead,customer", "stage=lead%2Ccustomer"],
    ["cursor=abc&sort=name.desc", "sort=name.desc"],
  ])("%j -> %j", (input, expected) => {
    expect(cleanViewQuery(input)).toBe(expected);
  });
});
