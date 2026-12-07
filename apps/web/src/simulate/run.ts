import {
  CLAIM_IDLE_MS,
  ConflictError,
  createContact,
  createLead,
  findMember,
  logActivity,
  nextLead,
  recordHistory,
  releaseClaim,
  undoChange,
  updateContact,
  type FieldClash,
  type Member,
} from "@leadline/core";
import { connect, createWorkspaceDefaults, newId, schema, type Db } from "@leadline/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { ClaimTracker, findLostEdits, type AuditedUpdate, type Write } from "./checks.ts";

// The team-mode simulator (task 5.8): N people, each on their own database connection, doing
// random work on one shared list at the same time for a while: editing the same contacts (and
// settling clashes by keeping theirs or taking the other person's), working the call queue,
// logging notes and undoing changes. Then it checks that no edit was lost and no lead was handed
// to two people. It makes its own workspace and deletes it afterwards.

export interface SimulationOptions {
  databaseUrl: string;
  users: number;
  durationMs: number;
  /** How many contacts everyone edits; fewer means more clashes. */
  contacts?: number;
  leads?: number;
  /** Keep the workspace afterwards, to look at it. */
  keep?: boolean;
  /** Progress lines, e.g. to stdout. */
  report?: (line: string) => void;
}

export interface SimulationResult {
  ok: boolean;
  users: number;
  seconds: number;
  actions: Record<string, number>;
  clashes: { total: number; keptMine: number; tookTheirs: number };
  lostEdits: string[];
  doubleClaims: string[];
  /** Anything unexpected that went wrong: each one fails the run. */
  errors: string[];
}

const EDITABLE = ["title", "phone", "email", "lastName"] as const;
type Editable = (typeof EDITABLE)[number];

const pick = <T>(items: readonly T[]): T | undefined =>
  items[Math.floor(Math.random() * items.length)];
const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
const between = (min: number, max: number) => min + Math.floor(Math.random() * (max - min));

/** Values that are new every time, so every save really changes the field. */
let counter = 0;
function freshValue(field: Editable): string {
  counter += 1;
  const n = String(counter);
  switch (field) {
    case "title":
      return `Title ${n}`;
    case "lastName":
      return `Surname ${n}`;
    case "email":
      return `sim-${n}@example.test`;
    case "phone":
      return `0300 ${String(1_000_000 + counter).slice(-7)}`;
  }
}

/** A field as the edit form shows it: what the person "had in front of them". */
async function openContact(db: Db, id: string) {
  const [row] = await db
    .select({
      title: schema.contacts.title,
      phone: schema.contacts.phoneRaw,
      email: schema.contacts.email,
      lastName: schema.contacts.lastName,
    })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, id));
  return row;
}

interface Person {
  member: Member;
  db: Db;
  close: () => Promise<void>;
}

interface Shared {
  contactIds: string[];
  claims: ClaimTracker;
  writes: Write[];
  actions: Record<string, number>;
  clashes: SimulationResult["clashes"];
  errors: string[];
}

const count = (shared: Shared, action: string) => {
  shared.actions[action] = (shared.actions[action] ?? 0) + 1;
};

/** Edits one or two fields of a contact the way a person does, settling any clash. */
async function editContact(person: Person, shared: Shared) {
  const id = pick(shared.contactIds);
  if (!id) return;
  const opened = await openContact(person.db, id);
  if (!opened) return;
  // Time with the form open: others save meanwhile.
  await sleep(between(0, 300));
  const fields = [...new Set([pick(EDITABLE), pick(EDITABLE)])].filter(
    (f): f is Editable => f !== undefined,
  );
  let changes: Partial<Record<Editable, string>> = Object.fromEntries(
    fields.map((f) => [f, freshValue(f)]),
  );
  let expected: Partial<Record<Editable, unknown>> = Object.fromEntries(
    fields.map((f) => [f, opened[f] ?? null]),
  );
  for (let attempt = 0; attempt < 4 && Object.keys(changes).length; attempt++) {
    try {
      await updateContact(person.db, person.member, { id, ...changes, expected });
      for (const [field, value] of Object.entries(changes)) {
        shared.writes.push({
          user: person.member.userId,
          recordId: id,
          field,
          expected: expected[field as Editable] ?? null,
          value,
        });
      }
      count(shared, "edit");
      return;
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      shared.clashes.total += 1;
      const clashes = (error.details?.clashes ?? []) as FieldClash[];
      if (Math.random() < 0.5) {
        // Keep mine: the clashing fields are saved again, now over the values seen in the prompt.
        shared.clashes.keptMine += 1;
        expected = {
          ...expected,
          ...Object.fromEntries(clashes.map((c) => [c.field, c.theirs])),
        };
      } else {
        // Take theirs: the clashing fields drop out; the rest are saved.
        shared.clashes.tookTheirs += 1;
        const theirs = new Set(clashes.map((c) => c.field));
        changes = Object.fromEntries(Object.entries(changes).filter(([f]) => !theirs.has(f)));
        expected = Object.fromEntries(Object.entries(expected).filter(([f]) => !theirs.has(f)));
      }
    }
  }
}

/** Takes the next lead, logs a call on it, and sometimes lets it go. */
async function workQueue(person: Person, shared: Shared) {
  const user = person.member.userId;
  shared.claims.leaving(user);
  const claim = await nextLead(person.db, person.member);
  count(shared, "next lead");
  if (!claim) return;
  shared.claims.claimed(user, claim.leadId, Date.now());
  await sleep(between(50, 400));
  await logActivity(person.db, person.member, {
    record: { type: "lead", id: claim.leadId },
    type: "call",
    body: "Simulated call",
  });
  shared.claims.renewed(user, claim.leadId, Date.now());
  count(shared, "call");
  if (Math.random() < 0.3) {
    shared.claims.leaving(user);
    await releaseClaim(person.db, person.member, { leadId: claim.leadId });
    count(shared, "release");
  }
}

async function logNote(person: Person, shared: Shared) {
  const id = pick(shared.contactIds);
  if (!id) return;
  await logActivity(person.db, person.member, {
    record: { type: "contact", id },
    type: "note",
    body: "Simulated note",
  });
  count(shared, "note");
}

/** Undoes a recent change to a contact; a clash just means someone changed it since. */
async function undoSomething(person: Person, shared: Shared) {
  const id = pick(shared.contactIds);
  if (!id) return;
  const { entries } = await recordHistory(person.db, person.member, { type: "contact", id });
  const entry = pick(entries.filter((e) => e.undoable).slice(0, 3));
  if (!entry) return;
  try {
    await undoChange(person.db, person.member, { auditId: entry.id });
    count(shared, "undo");
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
    count(shared, "undo refused");
  }
}

async function act(person: Person, shared: Shared) {
  const roll = Math.random();
  if (roll < 0.5) await editContact(person, shared);
  else if (roll < 0.8) await workQueue(person, shared);
  else if (roll < 0.92) await logNote(person, shared);
  else await undoSomething(person, shared);
}

async function setUp(
  db: Db,
  options: Required<Pick<SimulationOptions, "users" | "contacts" | "leads">>,
) {
  const [workspace] = await db
    .insert(schema.workspaces)
    .values({ name: `Simulation ${new Date().toISOString()}` })
    .returning({ id: schema.workspaces.id });
  if (!workspace) throw new Error("Couldn't create the simulation workspace.");
  const userIds: string[] = [];
  for (let i = 0; i < options.users; i++) {
    const id = newId();
    const meta = JSON.stringify({ full_name: `Sim user ${String(i + 1)}` });
    await db.execute(
      sql`insert into auth.users (id, email, raw_user_meta_data)
          values (${id}, ${`sim-user-${id}@example.test`}, ${meta}::jsonb)`,
    );
    // Admins see every record, so everyone works the same list.
    await db
      .insert(schema.memberships)
      .values({ workspaceId: workspace.id, userId: id, role: "admin" });
    userIds.push(id);
  }
  await createWorkspaceDefaults(db, workspace.id, userIds[0] ?? null);
  const first = await findMember(db, userIds[0] ?? "");
  if (!first) throw new Error("No simulated member.");
  const contactIds: string[] = [];
  for (let i = 0; i < options.contacts; i++) {
    const contact = await createContact(db, first, {
      firstName: `Contact ${String(i + 1)}`,
      title: "Buyer",
    });
    contactIds.push(contact.id);
  }
  for (let i = 0; i < options.leads; i++) {
    await createLead(db, first, { firstName: `Lead ${String(i + 1)}` });
  }
  return { workspaceId: workspace.id, userIds, contactIds };
}

async function tearDown(db: Db, workspaceId: string, userIds: readonly string[]) {
  await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  for (const id of userIds) await db.execute(sql`delete from auth.users where id = ${id}`);
}

export async function simulate(options: SimulationOptions): Promise<SimulationResult> {
  const report = options.report ?? (() => undefined);
  const { db: admin, close } = connect(options.databaseUrl, { max: 2 });
  const people: Person[] = [];
  let workspaceId = "";
  let userIds: string[] = [];
  try {
    const setup = await setUp(admin, {
      users: options.users,
      contacts: options.contacts ?? Math.max(5, options.users * 2),
      leads: options.leads ?? options.users * 20,
    });
    ({ workspaceId, userIds } = setup);
    for (const userId of userIds) {
      const member = await findMember(admin, userId);
      if (!member) throw new Error("No simulated member.");
      const { db, close: closePerson } = connect(options.databaseUrl, { max: 1 });
      people.push({ member, db, close: closePerson });
    }

    const shared: Shared = {
      contactIds: setup.contactIds,
      claims: new ClaimTracker(CLAIM_IDLE_MS),
      writes: [],
      actions: {},
      clashes: { total: 0, keptMine: 0, tookTheirs: 0 },
      errors: [],
    };
    report(
      `${String(options.users)} people, ${String(setup.contactIds.length)} contacts, ` +
        `${String(options.leads ?? options.users * 20)} leads, ` +
        `${String(Math.round(options.durationMs / 1000))} s`,
    );
    const started = Date.now();
    const end = started + options.durationMs;
    const ticker = setInterval(() => {
      const done = Object.values(shared.actions).reduce((a, b) => a + b, 0);
      report(`${String(Math.round((Date.now() - started) / 1000))} s: ${String(done)} actions`);
    }, 30_000);
    await Promise.all(
      people.map(async (person) => {
        while (Date.now() < end) {
          try {
            await act(person, shared);
          } catch (error) {
            shared.errors.push(error instanceof Error ? error.message : String(error));
          }
          await sleep(between(20, 150));
        }
      }),
    );
    clearInterval(ticker);
    const seconds = (Date.now() - started) / 1000;

    const audit: AuditedUpdate[] = await admin
      .select({
        actorId: schema.auditLog.actorId,
        entityId: schema.auditLog.entityId,
        oldValues: schema.auditLog.oldValues,
        newValues: schema.auditLog.newValues,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.workspaceId, workspaceId),
          eq(schema.auditLog.action, "contact.updated"),
          inArray(schema.auditLog.entityId, setup.contactIds),
        ),
      );
    const lostEdits = findLostEdits(shared.writes, audit);
    const doubleClaims = [...shared.claims.doubleClaims];
    return {
      ok: !lostEdits.length && !doubleClaims.length && !shared.errors.length,
      users: options.users,
      seconds,
      actions: shared.actions,
      clashes: shared.clashes,
      lostEdits,
      doubleClaims,
      errors: shared.errors,
    };
  } finally {
    await Promise.all(people.map((p) => p.close()));
    if (workspaceId && !options.keep) await tearDown(admin, workspaceId, userIds);
    await close();
  }
}
