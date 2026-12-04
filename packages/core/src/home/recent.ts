import { schema, type Db } from "@leadline/db";
import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { NotFoundError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { systemClock, type Clock } from "../providers/clock.ts";
import { asActor, created, isActive } from "../records/shared.ts";
import type { ListType } from "../schemas/lists.ts";
import { recentlyViewedQuery } from "../schemas/home.ts";
import { recordRef } from "../schemas/records.ts";
import type { Member } from "../workspaces/membership.ts";

const { accounts, cases, contacts, deals, leads, recordViews } = schema;

const TABLES: Record<ListType, PgTable> = {
  contact: contacts,
  account: accounts,
  lead: leads,
  deal: deals,
  case: cases,
};

export interface RecentRecord {
  type: ListType;
  id: string;
  name: string;
  viewedAt: Date;
}

export interface RecentDeps {
  clock: Clock;
}

/** Remembers that the actor opened a record, for "Recently viewed". Opening it again moves it up. */
export async function noteRecordView(
  db: Db,
  actor: Member,
  input: unknown,
  deps: Partial<RecentDeps> = {},
): Promise<void> {
  assertCan(actor, "records.read");
  const { clock } = { clock: systemClock, ...deps };
  const { type, id } = recordRef.parse(input);
  const now = clock.now();
  await asActor(db, actor, async (tx) => {
    // RLS limits the check to the actor's workspace, so another workspace's id is "not found".
    if (!(await isActive(tx, TABLES[type], id))) throw new NotFoundError("That record isn't here.");
    await tx
      .insert(recordViews)
      .values({
        ...created(actor),
        userId: actor.userId,
        recordType: type,
        recordId: id,
        viewedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          recordViews.workspaceId,
          recordViews.userId,
          recordViews.recordType,
          recordViews.recordId,
        ],
        set: { viewedAt: now, updatedAt: now, updatedBy: actor.userId },
      });
  });
}

/** The records the actor opened most recently, newest first; archived ones are left out. */
export async function listRecentlyViewed(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<RecentRecord[]> {
  assertCan(actor, "records.read");
  const { limit } = recentlyViewedQuery.parse(input);
  return asActor(db, actor, async (tx) => {
    const rows = await tx.execute<{
      type: ListType;
      id: string;
      name: string;
      viewed_at: string | Date;
    }>(sql`
      select v.record_type as type, v.record_id as id, v.viewed_at,
             coalesce(
               nullif(btrim(c.first_name || ' ' || c.last_name), ''),
               a.name,
               nullif(btrim(l.first_name || ' ' || l.last_name), ''), l.company_name,
               d.name, k.subject, '') as name
      from ${recordViews} v
      left join ${contacts} c on v.record_type = 'contact' and c.id = v.record_id
      left join ${accounts} a on v.record_type = 'account' and a.id = v.record_id
      left join ${leads} l on v.record_type = 'lead' and l.id = v.record_id
      left join ${deals} d on v.record_type = 'deal' and d.id = v.record_id
      left join ${cases} k on v.record_type = 'case' and k.id = v.record_id
      where v.workspace_id = ${actor.workspaceId} and v.user_id = ${actor.userId}
        and coalesce(c.id, a.id, l.id, d.id, k.id) is not null
        and coalesce(c.archived_at, a.archived_at, l.archived_at, d.archived_at, k.archived_at)
            is null
      order by v.viewed_at desc, v.id
      limit ${limit}`);
    return rows.map((r) => ({
      type: r.type,
      id: r.id,
      name: r.name,
      viewedAt: new Date(r.viewed_at),
    }));
  });
}
