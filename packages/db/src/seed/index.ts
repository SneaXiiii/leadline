import { createClient } from "@supabase/supabase-js";
import { eq, inArray, sql } from "drizzle-orm";
import { connect, type Db } from "../client.ts";
import { createWorkspaceDefaults } from "../defaults.ts";
import { auditLog, memberships, users, workspaces, type MembershipRole } from "../schema.ts";
import { seedDemoRecords } from "./demo.ts";
import { seedRecords } from "./records.ts";
import { seedTasks } from "./tasks.ts";

/** The demo password for every seeded user. Listed in docs/runbooks/demo.md. Local only. */
export const SEED_PASSWORD = "leadline-demo";

export const SEED_WORKSPACE = {
  id: "01938000-0000-7000-8000-000000000001",
  name: "Northwind Leads",
} as const;

export interface SeedUser {
  id: string;
  email: string;
  fullName: string;
  role: MembershipRole;
}

export const SEED_USERS: readonly SeedUser[] = [
  {
    id: "01938000-0000-7000-8000-000000000101",
    email: "admin@northwind.test",
    fullName: "Ayesha Admin",
    role: "admin",
  },
  {
    id: "01938000-0000-7000-8000-000000000102",
    email: "manager@northwind.test",
    fullName: "Bilal Manager",
    role: "manager",
  },
  {
    id: "01938000-0000-7000-8000-000000000103",
    email: "sara@northwind.test",
    fullName: "Sara Member",
    role: "member",
  },
  {
    id: "01938000-0000-7000-8000-000000000104",
    email: "omar@northwind.test",
    fullName: "Omar Member",
    role: "member",
  },
];

/** The demo company (task 6.1): `pnpm db:reset --demo` loads it instead of the default seed. */
export const DEMO_WORKSPACE = {
  id: "01938000-0000-7000-8000-00000000de01",
  name: "Crescent Packaging",
} as const;

export const DEMO_USERS: readonly SeedUser[] = [
  {
    id: "01938000-0000-7000-8000-00000000de11",
    email: "ayesha@crescent.test",
    fullName: "Ayesha Khan",
    role: "admin",
  },
  {
    id: "01938000-0000-7000-8000-00000000de12",
    email: "bilal@crescent.test",
    fullName: "Bilal Ahmed",
    role: "manager",
  },
  {
    id: "01938000-0000-7000-8000-00000000de13",
    email: "sara@crescent.test",
    fullName: "Sara Malik",
    role: "member",
  },
  {
    id: "01938000-0000-7000-8000-00000000de14",
    email: "hamza@crescent.test",
    fullName: "Hamza Qureshi",
    role: "member",
  },
];

export interface SeedOptions {
  databaseUrl: string;
  supabaseUrl: string;
  supabaseSecretKey: string;
}

/** Seeding wipes the seeded users and workspace first, so it must only ever touch a local stack. */
export function assertLocal(url: string): void {
  const { hostname } = new URL(url);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(hostname)) {
    throw new Error(`Refusing to seed ${hostname}: the seed only runs against a local stack.`);
  }
}

/** One seeded workspace: who is in it and how its records are loaded. */
interface SeedSet {
  workspace: { id: string; name: string };
  users: readonly SeedUser[];
  load: (tx: Db, workspaceId: string, users: readonly SeedUser[]) => Promise<void>;
}

/**
 * Loads the development workspace, its four users (1 admin, 1 manager, 2 members) and fictional
 * records (see SEED_COUNTS). Safe to run again: it first removes what an earlier run created,
 * then creates it all afresh.
 */
export async function seed(options: SeedOptions): Promise<void> {
  await loadSet(options, {
    workspace: SEED_WORKSPACE,
    users: SEED_USERS,
    load: async (tx, workspaceId, users) => {
      const ids = users.map((u) => u.id);
      await createWorkspaceDefaults(tx, workspaceId, ids[0] ?? null);
      await seedRecords(tx, workspaceId, ids);
      await seedTasks(tx, workspaceId, ids, new Date());
    },
  });
}

/**
 * Loads the demo company (task 6.1): the same data on every run, with dates moved to end on the
 * day of `now`. Like `seed`, it replaces an earlier run.
 */
export async function seedDemo(options: SeedOptions, now = new Date()): Promise<void> {
  await loadSet(options, {
    workspace: DEMO_WORKSPACE,
    users: DEMO_USERS,
    load: (tx, workspaceId, users) => seedDemoRecords(tx, workspaceId, users, now),
  });
}

async function loadSet(options: SeedOptions, set: SeedSet): Promise<void> {
  const { workspace: SEED_WORKSPACE, users: SEED_USERS } = set;
  assertLocal(options.databaseUrl);
  assertLocal(options.supabaseUrl);

  const admin = createClient(options.supabaseUrl, options.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.admin;
  const { db, close } = connect(options.databaseUrl, { max: 1 });
  try {
    // Remove an earlier run: the workspace (cascades), then the accounts (cascade to profiles).
    await db.delete(workspaces).where(eq(workspaces.id, SEED_WORKSPACE.id));
    const seededIds = SEED_USERS.map((u) => u.id);
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, seededIds));
    for (const { id } of existing) {
      const { error } = await admin.deleteUser(id);
      if (error) throw error;
    }

    for (const user of SEED_USERS) {
      const { error } = await admin.createUser({
        id: user.id,
        email: user.email,
        password: SEED_PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: user.fullName },
      });
      if (error) throw new Error(`Couldn't create ${user.email}: ${error.message}`);
    }

    const [first] = SEED_USERS;
    if (!first) throw new Error("no seed users");
    await db.transaction(async (tx) => {
      await tx.insert(workspaces).values({
        id: SEED_WORKSPACE.id,
        name: SEED_WORKSPACE.name,
        createdBy: first.id,
        updatedBy: first.id,
      });
      await tx.insert(auditLog).values({
        workspaceId: SEED_WORKSPACE.id,
        actorId: first.id,
        action: "workspace.created",
        entityType: "workspace",
        entityId: SEED_WORKSPACE.id,
        newValues: { name: SEED_WORKSPACE.name },
      });
      for (const user of SEED_USERS) {
        const [membership] = await tx
          .insert(memberships)
          .values({
            workspaceId: SEED_WORKSPACE.id,
            userId: user.id,
            role: user.role,
            // The members report to the manager, so the manager sees their records (task 5.2).
            managerId:
              user.role === "member"
                ? (SEED_USERS.find((u) => u.role === "manager")?.id ?? null)
                : null,
            createdBy: first.id,
            updatedBy: first.id,
          })
          .returning({ id: memberships.id });
        await tx.insert(auditLog).values({
          workspaceId: SEED_WORKSPACE.id,
          actorId: first.id,
          action: "membership.created",
          entityType: "membership",
          entityId: membership?.id ?? null,
          newValues: { userId: user.id, role: user.role },
        });
      }
      await set.load(tx, SEED_WORKSPACE.id, SEED_USERS);
    });
    // Fresh statistics after a bulk load, so list queries get good plans straight away.
    await db.execute(sql`analyze`);
  } finally {
    await close();
  }
}
export { DEMO_COUNTS, demoShift, seedDemoRecords } from "./demo.ts";
export { SEED_COUNTS } from "./records.ts";
export { seedTasks } from "./tasks.ts";
