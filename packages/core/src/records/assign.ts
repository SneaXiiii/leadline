import { schema, type Db, type Transaction } from "@leadline/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { listRecords } from "../lists/list.ts";
import { assertCan } from "../permissions/permissions.ts";
import { assignQuery, type ListType } from "../schemas/lists.ts";
import type { Member } from "../workspaces/membership.ts";
import { asActor } from "./shared.ts";

// Owners (task 5.1): give records to someone, a whole list view at a time.

const { accounts, auditLog, cases, contacts, deals, leads, memberships } = schema;

const TABLES = {
  contact: contacts,
  account: accounts,
  lead: leads,
  deal: deals,
  case: cases,
} satisfies Record<ListType, unknown>;

/** The most records one assignment changes. */
const MAX_RECORDS = 10_000;
const PAGE = 200;

/**
 * Refuses anyone `actor` can't give records to: people outside the workspace, and for a manager,
 * anyone but themselves and their team (task 5.2: they'd lose sight of the records).
 */
export async function assertAssignable(
  tx: Transaction,
  actor: Member,
  userIds: readonly string[],
): Promise<void> {
  const unique = [...new Set(userIds)];
  if (!unique.length) return;
  const found = await tx
    .select({ userId: memberships.userId, managerId: memberships.managerId })
    .from(memberships)
    .where(
      and(eq(memberships.workspaceId, actor.workspaceId), inArray(memberships.userId, unique)),
    );
  if (found.length !== unique.length) {
    throw new ValidationError("Records can only be given to people in this workspace.");
  }
  if (
    actor.role === "manager" &&
    found.some((m) => m.userId !== actor.userId && m.managerId !== actor.userId)
  ) {
    throw new ValidationError("Managers can give records only to themselves and their team.");
  }
}

/**
 * Gives every record the list view shows (same search and filters) to `ownerId`. Records they
 * already own are left alone. Each change bumps the version and is audited.
 */
export async function assignRecords(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<{ assigned: number }> {
  assertCan(actor, "records.assign");
  const { ownerId, ...view } = assignQuery.parse(input);
  await asActor(db, actor, (tx) => assertAssignable(tx, actor, [ownerId]));

  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await listRecords(db, actor, {
      ...view,
      limit: PAGE,
      ...(cursor ? { cursor } : {}),
    });
    ids.push(...page.rows.map((r) => r.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor && ids.length < MAX_RECORDS);

  let assigned = 0;
  for (let start = 0; start < ids.length; start += 1000) {
    const batch = ids.slice(start, start + 1000);
    assigned += await asActor(db, actor, async (tx) => {
      const table = TABLES[view.type];
      const before = await tx
        .select({ id: table.id, ownerId: table.ownerId })
        .from(table)
        .where(
          and(inArray(table.id, batch), sql`${table.ownerId} is distinct from ${ownerId}::uuid`),
        )
        .for("update");
      if (!before.length) return 0;
      await tx
        .update(table)
        .set({ ownerId, updatedBy: actor.userId, version: sql`${table.version} + 1` })
        .where(
          inArray(
            table.id,
            before.map((r) => r.id),
          ),
        );
      await tx.insert(auditLog).values(
        before.map((r) => ({
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: `${view.type}.assigned`,
          entityType: view.type,
          entityId: r.id,
          oldValues: { ownerId: r.ownerId },
          newValues: { ownerId },
        })),
      );
      return before.length;
    });
  }
  return { assigned };
}
