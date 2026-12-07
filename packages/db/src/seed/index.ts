import { createClient } from "@supabase/supabase-js";
import { eq, inArray, sql } from "drizzle-orm";
import { connect } from "../client.ts";
import { createWorkspaceDefaults } from "../defaults.ts";
import { auditLog, memberships, users, workspaces, type MembershipRole } from "../schema.ts";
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

/**
 * Loads the demo workspace, its four users (1 admin, 1 manager, 2 members) and fictional
 * records (see SEED_COUNTS). Safe to run
 * again: it first removes what an earlier run created, then creates it all afresh.
 */
export async function seed(options: SeedOptions): Promise<void> {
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
      await createWorkspaceDefaults(tx, SEED_WORKSPACE.id, first.id);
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
      await seedRecords(
        tx,
        SEED_WORKSPACE.id,
        SEED_USERS.map((u) => u.id),
      );
      await seedTasks(
        tx,
        SEED_WORKSPACE.id,
        SEED_USERS.map((u) => u.id),
        new Date(),
      );
    });
    // Fresh statistics after a bulk load, so list queries get good plans straight away.
    await db.execute(sql`analyze`);
  } finally {
    await close();
  }
}
export { SEED_COUNTS } from "./records.ts";
export { seedTasks } from "./tasks.ts";
