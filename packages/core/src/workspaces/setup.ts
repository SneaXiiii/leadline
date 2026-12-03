import { createWorkspaceDefaults, schema, type Db } from "@leadline/db";
import { sql } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { ConflictError } from "../errors.ts";
import type { AuthAdmin } from "../providers/auth-admin.ts";
import { setupInput } from "../schemas/workspaces.ts";

const { memberships, users, workspaces } = schema;

/** True until the first workspace exists. System check: call with the owner connection. */
export async function isFirstRun(db: Db): Promise<boolean> {
  const rows = await db.select({ id: workspaces.id }).from(workspaces).limit(1);
  return rows.length === 0;
}

/**
 * First-run setup: creates the first workspace and its first admin. Refused once any workspace
 * exists. A system action (nobody is signed in yet), so it runs as the owner, not under RLS.
 */
export async function setUpFirstWorkspace(
  db: Db,
  auth: AuthAdmin,
  input: unknown,
): Promise<{ workspaceId: string; userId: string }> {
  const data = setupInput.parse(input);
  const alreadySetUp = () => new ConflictError("Leadline is already set up. Sign in instead.");
  if (!(await isFirstRun(db))) throw alreadySetUp();

  const { id: userId } = await auth.createUser({
    email: data.email,
    password: data.password,
    fullName: data.fullName,
  });
  try {
    return await db.transaction(async (tx) => {
      // Two people submitting at once: only the first gets through.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('leadline:first-run'))`);
      if (!(await isFirstRun(tx))) throw alreadySetUp();

      await tx
        .insert(users)
        .values({ id: userId, email: data.email, fullName: data.fullName })
        .onConflictDoUpdate({ target: users.id, set: { fullName: data.fullName } });
      const [workspace] = await tx
        .insert(workspaces)
        .values({ name: data.workspaceName, createdBy: userId, updatedBy: userId })
        .returning({ id: workspaces.id });
      if (!workspace) throw new Error("workspace insert returned nothing");
      await createWorkspaceDefaults(tx, workspace.id, userId);
      const [membership] = await tx
        .insert(memberships)
        .values({
          workspaceId: workspace.id,
          userId,
          role: "admin",
          createdBy: userId,
          updatedBy: userId,
        })
        .returning({ id: memberships.id });

      await recordAudit(tx, {
        workspaceId: workspace.id,
        actorId: userId,
        action: "workspace.created",
        entityType: "workspace",
        entityId: workspace.id,
        newValues: { name: data.workspaceName },
      });
      await recordAudit(tx, {
        workspaceId: workspace.id,
        actorId: userId,
        action: "membership.created",
        entityType: "membership",
        entityId: membership?.id ?? null,
        newValues: { userId, role: "admin" },
      });
      return { workspaceId: workspace.id, userId };
    });
  } catch (error) {
    // Don't leave an account behind that belongs to no workspace.
    await auth.deleteUser(userId);
    throw error;
  }
}
