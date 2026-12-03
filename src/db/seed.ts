import { sql } from "drizzle-orm";
import { DEMO_SHEET_ID, demoSheet } from "@/lib/dev/fake-sheet";
import { Random } from "@/lib/random";
import { schema, tableNames, type Db } from "./index";

/**
 * Fills the database with a realistic workspace: an admin, a manager, reps, a linked sheet,
 * leads in several countries (with some duplicates and some missing phones) and their history.
 *
 * The same options always produce exactly the same rows, ids and timestamps included.
 */
export interface SeedOptions {
  leads?: number;
  reps?: number;
  /** Change this to get a different, equally repeatable data set. */
  seed?: number;
}

export interface SeedResult {
  workspaceId: string;
  users: number;
  leads: number;
  activities: number;
  notes: number;
  tasks: number;
}

/** Every seeded timestamp is counted back (or forward) from this fixed moment. */
export const SEED_NOW = new Date("2026-11-02T09:00:00Z");

export const SEED_STATUSES = ["New", "Contacted", "Interested", "Not interested", "Won", "Lost"];
export const SEED_CALL_OUTCOMES = [
  "No answer",
  "Busy",
  "Wrong number",
  "Callback requested",
  "Answered",
];

const STATUS_WEIGHTS = [45, 25, 12, 8, 5, 5];

const STAFF = [
  { email: "admin@leadline.test", name: "Ayesha Malik", role: "admin" },
  { email: "manager@leadline.test", name: "Bilal Ahmed", role: "manager" },
] as const;
const REP_NAMES = ["Ali Raza", "Sana Tariq", "Omar Sheikh", "Hina Javed", "Daniel Brooks"];

const COUNTRIES = [
  {
    weight: 55,
    timezone: "Asia/Karachi",
    cities: ["Karachi", "Lahore", "Islamabad", "Faisalabad", "Multan"],
    phone: (r: Random) => `+923${r.digits(2, "0123")}${r.digits(7)}`,
  },
  {
    weight: 20,
    timezone: "America/New_York",
    cities: ["New York", "Boston", "Miami", "Atlanta"],
    phone: (r: Random) => `+1${r.pick(["212", "617", "305", "404"])}${r.int(2, 9)}${r.digits(6)}`,
  },
  {
    weight: 15,
    timezone: "Europe/London",
    cities: ["London", "Manchester", "Birmingham", "Leeds"],
    phone: (r: Random) => `+447${r.digits(9)}`,
  },
  {
    weight: 10,
    timezone: "Asia/Dubai",
    cities: ["Dubai", "Abu Dhabi", "Sharjah"],
    phone: (r: Random) => `+9715${r.digits(8)}`,
  },
];

const FIRST_NAMES = [
  "Sara", "Ahmed", "Fatima", "Usman", "Zainab", "Hamza", "Maryam", "Imran", "Nida", "Kamran",
  "Emma", "James", "Olivia", "Noah", "Sophia", "Liam", "Layla", "Yusuf", "Mariam", "Khalid",
]; // prettier-ignore
const LAST_NAMES = [
  "Khan", "Hussain", "Iqbal", "Butt", "Chaudhry", "Siddiqui", "Qureshi", "Farooq", "Mirza",
  "Smith", "Johnson", "Taylor", "Walker", "Evans", "Al Mansoori", "Haddad", "Rahman", "Aziz",
]; // prettier-ignore
const COMPANIES = [
  "Indus Textiles", "Crescent Traders", "Bright Path Academy", "Northwind Logistics",
  "Blue Harbor Realty", "Summit Dental", "Kite Digital", "Atlas Motors", "Green Leaf Foods",
  "Pearl Travel", "Falcon Security", "Oak & Stone Interiors",
]; // prettier-ignore
const LEAD_SOURCES = ["Facebook Ads", "Website", "Referral", "Expo"];
const NOTE_BODIES = [
  "Asked for the price list by email.",
  "Decision maker is travelling, try again next week.",
  "Prefers WhatsApp over calls.",
  "Comparing us with another supplier.",
  "Wants a demo for the whole team.",
  "Budget approved, waiting on paperwork.",
];

const CHUNK = 1000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Removes every workspace and user, and with them every row in every other table. Also puts the fake clock back. */
export async function clearData(db: Db): Promise<void> {
  await db.execute(sql`truncate table workspaces, users, dev_state cascade`);
}

export async function seed(db: Db, options: SeedOptions = {}): Promise<SeedResult> {
  const leadCount = options.leads ?? 5000;
  const repCount = options.reps ?? 5;
  const r = new Random(options.seed ?? 1);
  const ago = (ms: number) => new Date(SEED_NOW.getTime() - ms);

  await clearData(db);

  const workspaceId = r.uuid();
  await db.insert(schema.workspaces).values({
    id: workspaceId,
    name: "Acme Sales",
    createdAt: ago(60 * DAY),
  });

  const people = [
    ...STAFF,
    ...Array.from({ length: repCount }, (_, i) => ({
      email: `rep${i + 1}@leadline.test`,
      name: REP_NAMES[i] ?? `Rep ${i + 1}`,
      role: "rep" as const,
    })),
  ].map((person) => ({ ...person, id: r.uuid() }));
  await db
    .insert(schema.users)
    .values(people.map(({ id, email, name }) => ({ id, email, name, createdAt: ago(60 * DAY) })));
  await db
    .insert(schema.memberships)
    .values(
      people.map(({ id, role }) => ({ workspaceId, userId: id, role, createdAt: ago(60 * DAY) })),
    );
  // Someone who has signed in but isn't in a workspace yet, for trying the welcome and invite flow.
  await db.insert(schema.users).values({
    id: r.uuid(),
    email: "newcomer@leadline.test",
    name: "Nadia Yousaf",
    createdAt: ago(DAY),
  });
  // A fake Google Sheet to connect to from the import page when PROVIDERS=fake.
  await db.insert(schema.devState).values({
    key: `fake_sheet:${DEMO_SHEET_ID}`,
    value: demoSheet(),
    updatedAt: ago(DAY),
  });
  const admin = people[0];
  const reps = people.filter((person) => person.role === "rep");

  const sourceId = r.uuid();
  await db.insert(schema.sources).values({
    id: sourceId,
    workspaceId,
    kind: "google_sheet",
    name: "Acme leads (Google Sheet)",
    externalId: "fake-sheet-acme-leads",
    tab: "Leads",
    columnMapping: { Name: "name", Company: "company", Phone: "phone", Email: "email" },
    createdBy: admin.id,
    createdAt: ago(31 * DAY),
  });

  const leads: (typeof schema.leads.$inferInsert)[] = [];
  const links: (typeof schema.leadSourceLinks.$inferInsert)[] = [];
  const activities: (typeof schema.activities.$inferInsert)[] = [];
  const notes: (typeof schema.notes.$inferInsert)[] = [];
  const tasks: (typeof schema.tasks.$inferInsert)[] = [];

  for (let i = 0; i < leadCount; i++) {
    const id = r.uuid();
    const country = r.weighted(COUNTRIES, COUNTRIES.map((c) => c.weight)); // prettier-ignore
    const first = r.pick(FIRST_NAMES);
    const last = r.pick(LAST_NAMES);
    // Leads arrive over the 30 days before SEED_NOW, oldest first.
    const createdAt = ago(30 * DAY - Math.floor((i / Math.max(leadCount, 1)) * 29 * DAY));

    let phone: string | null = r.chance(0.97) ? country.phone(r) : null;
    let email: string | null = r.chance(0.85)
      ? `${first}.${last.replaceAll(" ", "")}${i}@example.com`.toLowerCase()
      : null;
    // About 3% repeat an earlier lead's phone or email, for the duplicate checks.
    if (i > 20 && r.chance(0.03)) {
      const earlier = leads[r.int(0, i - 1)];
      if (r.chance(0.66) && earlier.phone) phone = earlier.phone;
      else if (earlier.email) email = earlier.email;
    }

    const status = r.weighted(SEED_STATUSES, STATUS_WEIGHTS);
    const owner = reps.length > 0 && r.chance(0.85) ? reps[i % reps.length] : null;
    const lead: typeof schema.leads.$inferInsert = {
      id,
      workspaceId,
      name: `${first} ${last}`,
      company: r.chance(0.7) ? r.pick(COMPANIES) : null,
      phone,
      email,
      status,
      ownerId: owner?.id ?? null,
      timezone: country.timezone,
      custom: {
        City: r.pick(country.cities),
        Budget: r.int(1, 40) * 500,
        "Lead source": r.pick(LEAD_SOURCES),
      },
      version: 1,
      lastContactedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    leads.push(lead);

    links.push({ id: r.uuid(), workspaceId, leadId: id, sourceId, crmId: r.uuid(), createdAt });
    activities.push({
      id: r.uuid(),
      workspaceId,
      leadId: id,
      actorId: null,
      type: "import",
      data: { sourceId },
      occurredAt: createdAt,
      createdAt,
    });
    if (status === "New") continue;

    // Worked leads get a few calls, a status change, sometimes a note and a callback.
    const actor = owner ?? r.pick(reps.length > 0 ? reps : people);
    let at = createdAt.getTime();
    let outcome = "";
    const calls = r.int(1, 3);
    for (let call = 0; call < calls; call++) {
      at += r.int(30, 600) * MINUTE;
      const isLast = call === calls - 1;
      outcome =
        isLast && status !== "Contacted" ? "Answered" : r.pick(SEED_CALL_OUTCOMES.slice(0, 4));
      activities.push({
        id: r.uuid(),
        workspaceId,
        leadId: id,
        actorId: actor.id,
        type: "call",
        data: { outcome, durationSeconds: outcome === "Answered" ? r.int(40, 900) : 0 },
        occurredAt: new Date(at),
        createdAt: new Date(at),
      });
    }
    const lastCallAt = new Date(at);
    activities.push({
      id: r.uuid(),
      workspaceId,
      leadId: id,
      actorId: actor.id,
      type: "status_change",
      data: { from: "New", to: status },
      occurredAt: lastCallAt,
      createdAt: lastCallAt,
    });
    lead.lastContactedAt = lastCallAt;
    lead.updatedAt = lastCallAt;
    lead.version = 2;

    if (r.chance(0.4)) {
      const noteId = r.uuid();
      const noteAt = new Date(at + MINUTE);
      const body = r.pick(NOTE_BODIES);
      notes.push({
        id: noteId,
        workspaceId,
        leadId: id,
        authorId: actor.id,
        body,
        createdAt: noteAt,
        updatedAt: noteAt,
      });
      activities.push({
        id: r.uuid(),
        workspaceId,
        leadId: id,
        actorId: actor.id,
        type: "note",
        data: { noteId },
        occurredAt: noteAt,
        createdAt: noteAt,
      });
    }
    if (outcome === "Callback requested") {
      // Due between two days before and five days after SEED_NOW, so some are overdue.
      tasks.push({
        id: r.uuid(),
        workspaceId,
        leadId: id,
        assigneeId: actor.id,
        kind: "callback",
        status: "open",
        dueAt: new Date(SEED_NOW.getTime() + r.int(-2 * 24 * 60, 5 * 24 * 60) * MINUTE),
        timezone: country.timezone,
        note: "Asked us to call back",
        createdBy: actor.id,
        createdAt: lastCallAt,
      });
    }
  }

  for (const rows of chunks(leads)) await db.insert(schema.leads).values(rows);
  for (const rows of chunks(links)) await db.insert(schema.leadSourceLinks).values(rows);
  for (const rows of chunks(activities)) await db.insert(schema.activities).values(rows);
  for (const rows of chunks(notes)) await db.insert(schema.notes).values(rows);
  for (const rows of chunks(tasks)) await db.insert(schema.tasks).values(rows);

  return {
    workspaceId,
    users: people.length + 1,
    leads: leads.length,
    activities: activities.length,
    notes: notes.length,
    tasks: tasks.length,
  };
}

/** A fingerprint of every row in every table. Two databases with the same data match. */
export async function dataDigest(db: Db): Promise<string> {
  const parts: string[] = [];
  // Every table in the schema, so a new table is fingerprinted without anyone remembering to.
  for (const table of tableNames()) {
    const [row] = await db.execute<{ count: number; digest: string | null }>(
      sql`select count(*)::int as count, md5(string_agg(t::text, '|' order by t::text)) as digest
          from ${sql.identifier(table)} t`,
    );
    parts.push(`${table}:${row.count}:${row.digest ?? "-"}`);
  }
  const [{ digest }] = await db.execute<{ digest: string }>(
    sql`select md5(${parts.join("\n")}) as digest`,
  );
  return digest;
}

function* chunks<T>(rows: T[]): Generator<T[]> {
  for (let i = 0; i < rows.length; i += CHUNK) yield rows.slice(i, i + CHUNK);
}
