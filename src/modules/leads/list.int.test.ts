import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { schema, type Db } from "@/db";
import { seed } from "@/db/seed";
import { findAppUser, type AppUser, type Role } from "@/lib/auth/users";
import { ForbiddenError } from "@/lib/errors";
import { test } from "@/test/db";
import { makeLead, makeMember, makeSource, makeWorkspace } from "@/test/factories";
import {
  DEFAULT_QUERY,
  deleteView,
  getLead,
  leadFilterOptions,
  listLeads,
  listViews,
  normalizeQuery,
  queryFromSearchParams,
  queryToSearchParams,
  saveView,
  UNASSIGNED,
} from "./list";

const { leads, users, leadSourceLinks } = schema;

async function member(db: Db, role: Role, workspaceId: string): Promise<AppUser> {
  return (await findAppUser(db, (await makeMember(db, workspaceId, role)).id))!;
}

async function seeded(db: Db, email: string): Promise<AppUser> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  return (await findAppUser(db, row.id))!;
}

/** A small workspace with leads that differ in every way the list can filter and sort on. */
async function smallWorkspace(db: Db) {
  const workspace = await makeWorkspace(db);
  const rep = await member(db, "rep", workspace.id);
  const other = await member(db, "rep", workspace.id);
  const at = (day: number) => new Date(Date.UTC(2026, 10, day));
  const make = (overrides: Partial<typeof leads.$inferInsert>) =>
    makeLead(db, workspace.id, overrides);
  const sara = await make({
    name: "Sara Khan",
    company: "Indus Textiles",
    phone: "+923001234567",
    email: "sara.khan@example.com",
    status: "New",
    ownerId: rep.id,
    createdAt: at(1),
    custom: { City: "Lahore" },
  });
  const emma = await make({
    name: "Emma Smith",
    company: "Summit Dental",
    phone: "+12127365000",
    email: "emma@example.com",
    status: "Won",
    ownerId: other.id,
    createdAt: at(2),
    lastContactedAt: at(5),
    custom: { Budget: "5000" },
  });
  const ahmed = await make({
    name: "Ahmed Hussain",
    company: null,
    phone: null,
    email: null,
    status: "New",
    ownerId: null,
    createdAt: at(3),
    review: { phone: { raw: "call after 5", problem: "Not a phone number" } },
  });
  const percent = await make({
    name: "100% Cotton_Co",
    company: "Indus Mills",
    status: "Contacted",
    ownerId: rep.id,
    createdAt: at(4),
    lastContactedAt: at(6),
  });
  return { workspace, rep, other, sara, emma, ahmed, percent };
}

const names = (page: { rows: { name: string | null }[] }) => page.rows.map((row) => row.name);

describe("lead list", () => {
  test("lists newest first by default, with the owner's name and a total", async ({ db }) => {
    const { rep } = await smallWorkspace(db);
    const page = await listLeads(db, rep);
    expect(page.total).toBe(4);
    expect(names(page)).toEqual(["100% Cotton_Co", "Ahmed Hussain", "Emma Smith", "Sara Khan"]);
    expect(page.rows[3]).toMatchObject({
      phone: "+923001234567",
      ownerId: rep.id,
      ownerName: "Test User",
      custom: { City: "Lahore" },
      review: {},
    });
  });

  test("searches name, company, email and phone, however the phone is typed", async ({ db }) => {
    const { rep } = await smallWorkspace(db);
    const search = async (q: string) => names(await listLeads(db, rep, { q, sort: "name" }));

    expect(await search("khan")).toEqual(["Sara Khan"]);
    expect(await search("INDUS")).toEqual(["100% Cotton_Co", "Sara Khan"]);
    expect(await search("emma@")).toEqual(["Emma Smith"]);
    expect(await search("0300 123")).toEqual(["Sara Khan"]);
    expect(await search("+92 300")).toEqual(["Sara Khan"]);
    expect(await search("(212) 736")).toEqual(["Emma Smith"]);
    expect(await search("nobody")).toEqual([]);
    // % and _ are ordinary characters in a search, not wildcards.
    expect(await search("100%")).toEqual(["100% Cotton_Co"]);
    expect(await search("%")).toEqual(["100% Cotton_Co"]);
    expect(await search("cotton_co")).toEqual(["100% Cotton_Co"]);
    expect(await search("a_m")).toEqual([]);
  });

  test("filters by status, owner, needs review and source, alone and combined", async ({ db }) => {
    const { workspace, rep, other, sara } = await smallWorkspace(db);
    const filter = async (query: Parameters<typeof listLeads>[2]) =>
      names(await listLeads(db, rep, { ...query, sort: "name" }));

    expect(await filter({ status: ["New"] })).toEqual(["Ahmed Hussain", "Sara Khan"]);
    expect(await filter({ status: ["Won", "Contacted"] })).toEqual([
      "100% Cotton_Co",
      "Emma Smith",
    ]);
    expect(await filter({ owner: [other.id] })).toEqual(["Emma Smith"]);
    expect(await filter({ owner: [UNASSIGNED] })).toEqual(["Ahmed Hussain"]);
    expect(await filter({ owner: [UNASSIGNED, other.id] })).toEqual([
      "Ahmed Hussain",
      "Emma Smith",
    ]);
    expect(await filter({ review: true })).toEqual(["Ahmed Hussain"]);
    expect(await filter({ status: ["New"], owner: [rep.id], q: "sara" })).toEqual(["Sara Khan"]);
    expect(await filter({ status: ["Won"], owner: [rep.id] })).toEqual([]);

    const source = await makeSource(db, workspace.id);
    await db
      .insert(leadSourceLinks)
      .values({ workspaceId: workspace.id, leadId: sara.id, sourceId: source.id });
    expect(await filter({ sourceId: source.id })).toEqual(["Sara Khan"]);
  });

  test("sorts by each column both ways, with blanks last", async ({ db }) => {
    const { rep } = await smallWorkspace(db);
    const sorted = async (sort: string, dir: string) =>
      names(await listLeads(db, rep, normalizeQuery({ sort, dir })));

    expect(await sorted("name", "asc")).toEqual([
      "100% Cotton_Co",
      "Ahmed Hussain",
      "Emma Smith",
      "Sara Khan",
    ]);
    expect(await sorted("name", "desc")).toEqual([
      "Sara Khan",
      "Emma Smith",
      "Ahmed Hussain",
      "100% Cotton_Co",
    ]);
    // Ahmed has no company and has never been contacted: last in both directions.
    expect((await sorted("company", "asc")).at(-1)).toBe("Ahmed Hussain");
    expect((await sorted("company", "desc")).at(-1)).toBe("Ahmed Hussain");
    // Two leads were never contacted; they come last, in either order.
    const byContact = await sorted("lastContacted", "desc");
    expect(byContact.slice(0, 2)).toEqual(["100% Cotton_Co", "Emma Smith"]);
    expect(byContact.slice(2).sort()).toEqual(["Ahmed Hussain", "Sara Khan"]);
    expect((await sorted("lastContacted", "asc")).slice(0, 2)).toEqual([
      "Emma Smith",
      "100% Cotton_Co",
    ]);
    expect((await sorted("status", "asc"))[0]).toBe("100% Cotton_Co");
    expect(await sorted("created", "asc")).toEqual([
      "Sara Khan",
      "Emma Smith",
      "Ahmed Hussain",
      "100% Cotton_Co",
    ]);
  });

  test("pages through the list without repeating or skipping a lead", async ({ db }) => {
    const { workspaceId } = await seed(db, { leads: 250, reps: 2 });
    const rep = await seeded(db, "rep1@leadline.test");

    const seen: string[] = [];
    for (let offset = 0; offset < 250; offset += 60) {
      // Sorted by status: many ties, so the order only holds if it is stable.
      const page = await listLeads(db, rep, { sort: "status", dir: "asc", offset, limit: 60 });
      expect(page.total).toBe(250);
      expect(page.offset).toBe(offset);
      seen.push(...page.rows.map((row) => row.id));
    }
    expect(seen).toHaveLength(250);
    expect(new Set(seen).size).toBe(250);

    const all = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.workspaceId, workspaceId));
    expect(new Set(all.map((row) => row.id))).toEqual(new Set(seen));
    // Page size is capped, and nonsense paging falls back to the first page.
    expect((await listLeads(db, rep, { limit: 5000 })).rows).toHaveLength(200);
    expect((await listLeads(db, rep, { offset: -5, limit: 0 })).rows).toHaveLength(100);
  });

  test("never shows another workspace's leads, and needs a workspace member", async ({ db }) => {
    const { rep, sara } = await smallWorkspace(db);
    const outsider = await member(db, "admin", (await makeWorkspace(db)).id);

    expect((await listLeads(db, outsider)).total).toBe(0);
    expect((await listLeads(db, outsider, { q: "sara" })).rows).toEqual([]);
    expect(await getLead(db, outsider, sara.id)).toBeNull();
    expect((await leadFilterOptions(db, outsider)).statuses).toEqual([]);

    await expect(listLeads(db, null)).rejects.toThrow(ForbiddenError);
    const noWorkspace: AppUser = { ...rep, membership: null };
    await expect(listLeads(db, noWorkspace)).rejects.toThrow(ForbiddenError);
    await expect(getLead(db, noWorkspace, sara.id)).rejects.toThrow(ForbiddenError);
  });

  test("offers the workspace's statuses, people, sources and custom fields as filters", async ({
    db,
  }) => {
    const { workspace, rep } = await smallWorkspace(db);
    await makeSource(db, workspace.id, {
      name: "Leads.csv",
      columnMapping: { Name: "name", Town: "custom:Town", Notes: "skip" },
    });
    const options = await leadFilterOptions(db, rep);
    expect(options.statuses).toEqual(["Contacted", "New", "Won"]);
    expect(options.owners).toHaveLength(2);
    expect(options.sources.map((source) => source.name)).toEqual(["Leads.csv"]);
    expect(options.customFields).toEqual(["Budget", "City", "Town"]);
  });
});

describe("list queries", () => {
  test("bad input falls back to defaults instead of failing", () => {
    expect(normalizeQuery(null)).toEqual(DEFAULT_QUERY);
    expect(
      normalizeQuery({
        q: 42,
        status: "New",
        owner: ["not-a-uuid", UNASSIGNED],
        sort: "password",
        dir: "sideways",
        sourceId: "'; drop table leads; --",
        review: "true",
      }),
    ).toEqual({ ...DEFAULT_QUERY, status: ["New"], owner: [UNASSIGNED], review: true });
    // Names sort A to Z unless told otherwise; the newest lead comes first by default.
    expect(normalizeQuery({ sort: "name" }).dir).toBe("asc");
    expect(normalizeQuery({}).dir).toBe("desc");
  });

  test("a query survives a trip through the URL", () => {
    const query = normalizeQuery({
      q: "khan & co",
      status: ["New", "Not interested"],
      owner: [UNASSIGNED],
      review: true,
      sort: "company",
      dir: "desc",
    });
    expect(queryFromSearchParams(queryToSearchParams(query))).toEqual(query);
    expect(queryFromSearchParams(new URLSearchParams(""))).toEqual(DEFAULT_QUERY);
  });
});

describe("saved views", () => {
  test("a view is saved per person, replaced by name, and deleted by its owner only", async ({
    db,
  }) => {
    const { rep, other } = await smallWorkspace(db);
    const config = { query: { q: "khan", status: ["New"] }, columns: ["name", "phone", "City"] };

    const saved = await saveView(db, rep, { name: "  My new leads ", config });
    expect(saved.name).toBe("My new leads");
    expect(saved.config).toEqual({
      query: { ...DEFAULT_QUERY, q: "khan", status: ["New"] },
      columns: ["name", "phone", "City"],
    });
    await saveView(db, rep, { name: "Another", config: {} });

    // Saving under the same name replaces the view instead of adding a second one.
    const replaced = await saveView(db, rep, {
      name: "My new leads",
      config: { ...config, columns: ["name"] },
    });
    expect(replaced.id).toBe(saved.id);
    const mine = await listViews(db, rep);
    expect(mine.map((view) => view.name)).toEqual(["Another", "My new leads"]);
    expect(mine[1].config.columns).toEqual(["name"]);

    // Views are personal.
    expect(await listViews(db, other)).toEqual([]);
    await deleteView(db, other, saved.id);
    expect(await listViews(db, rep)).toHaveLength(2);
    await deleteView(db, rep, saved.id);
    await deleteView(db, rep, "not-an-id");
    expect((await listViews(db, rep)).map((view) => view.name)).toEqual(["Another"]);

    await expect(saveView(db, rep, { name: "  ", config })).rejects.toThrow("Give the view a name");
    await expect(saveView(db, null, { name: "x", config })).rejects.toThrow(ForbiddenError);
  });
});

describe("lead page", () => {
  test("returns every field, the custom fields and where the lead came from", async ({ db }) => {
    const { workspace, rep, sara } = await smallWorkspace(db);
    const source = await makeSource(db, workspace.id, {
      kind: "upload_csv",
      name: "October leads.csv",
      tab: null,
    });
    await db.insert(leadSourceLinks).values({
      workspaceId: workspace.id,
      leadId: sara.id,
      sourceId: source.id,
      rowNumber: 12,
      createdAt: new Date("2026-11-01T08:00:00Z"),
    });

    const lead = await getLead(db, rep, sara.id);
    expect(lead).toMatchObject({
      id: sara.id,
      name: "Sara Khan",
      company: "Indus Textiles",
      phone: "+923001234567",
      email: "sara.khan@example.com",
      status: "New",
      ownerName: "Test User",
      custom: { City: "Lahore" },
      review: {},
      origins: [
        {
          sourceId: source.id,
          sourceName: "October leads.csv",
          kind: "upload_csv",
          rowNumber: 12,
          importedAt: new Date("2026-11-01T08:00:00Z"),
        },
      ],
    });
    expect(await getLead(db, rep, "not-a-uuid")).toBeNull();
    expect(await getLead(db, rep, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("speed on 50,000 leads", () => {
  test(
    "a page, a search, a filter and a sort each come back quickly",
    { timeout: 180_000 },
    async ({ db }) => {
      await seed(db, { leads: 50_000, reps: 5 });
      await db.execute("analyze leads");
      const rep = await seeded(db, "rep1@leadline.test");

      const timings: Record<string, number> = {};
      const time = async (label: string, query: Parameters<typeof listLeads>[2]) => {
        // Best of three, so one slow moment on a busy laptop doesn't fail the build.
        let best = Infinity;
        let page = await listLeads(db, rep, query);
        for (let i = 0; i < 3; i++) {
          const started = performance.now();
          page = await listLeads(db, rep, query);
          best = Math.min(best, performance.now() - started);
        }
        timings[label] = Math.round(best);
        return page;
      };

      expect((await time("first page", {})).total).toBe(50_000);
      expect((await time("deep page (row 40,000)", { offset: 40_000 })).rows).toHaveLength(100);
      expect((await time("search by name", { q: "khan" })).total).toBeGreaterThan(100);
      expect((await time("search by phone", { q: "0300" })).total).toBeGreaterThan(10);
      expect((await time("search with no match", { q: "zzzzzz" })).total).toBe(0);
      expect((await time("filter by status", { status: ["Won"] })).total).toBeGreaterThan(100);
      expect((await time("filter by owner", { owner: [rep.id] })).total).toBeGreaterThan(100);
      expect((await time("sort by name", { sort: "name", dir: "asc" })).rows).toHaveLength(100);
      expect(
        (await time("sort by last contacted", { sort: "lastContacted", dir: "desc" })).rows,
      ).toHaveLength(100);
      expect(
        (await time("search + filter + sort", { q: "a", status: ["New"], sort: "company" })).total,
      ).toBeGreaterThan(100);

      const started = performance.now();
      await leadFilterOptions(db, rep);
      timings["filter options"] = Math.round(performance.now() - started);

      console.log("Lead list on 50,000 leads (ms):", timings);
      // The budget for something to feel instant is about 100 ms; CI machines get headroom.
      for (const [label, ms] of Object.entries(timings)) {
        expect(ms, label).toBeLessThan(500);
      }
    },
  );
});
