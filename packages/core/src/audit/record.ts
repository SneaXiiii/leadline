import { schema, type Db } from "@leadline/db";

export interface AuditEntry {
  workspaceId: string;
  actorId: string | null;
  /** What happened, as `entity.verb`, e.g. "membership.role_changed". */
  action: string;
  entityType: string;
  entityId: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

/** Appends an entry to the workspace's audit log. Call it in the same transaction as the change. */
export async function recordAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.insert(schema.auditLog).values({
    workspaceId: entry.workspaceId,
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    oldValues: entry.oldValues ?? null,
    newValues: entry.newValues ?? null,
  });
}
