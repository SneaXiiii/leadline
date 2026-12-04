import { schema, type Db } from "@leadline/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, created, found } from "../records/shared.ts";
import { viewDelete, viewListInput, viewSave } from "../schemas/views.ts";
import type { Member } from "../workspaces/membership.ts";

const { savedViews } = schema;

export interface SavedView {
  id: string;
  name: string;
  /** The list's URL query string, without the `view` marker. */
  query: string;
}

/** Keys that describe a moment, not a view: they are never saved. */
const TRANSIENT = ["view", "cursor"];

/** The query string as stored: parsed and re-encoded, with transient keys removed. */
export function cleanViewQuery(query: string): string {
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  for (const key of TRANSIENT) params.delete(key);
  return params.toString();
}

const columns = { id: savedViews.id, name: savedViews.name, query: savedViews.query };

/** The actor's own saved views for one list, by name. */
export async function listSavedViews(db: Db, actor: Member, input: unknown): Promise<SavedView[]> {
  assertCan(actor, "views.manage");
  const { type } = viewListInput.parse(input);
  return asActor(db, actor, (tx) =>
    tx
      .select(columns)
      .from(savedViews)
      .where(
        and(
          eq(savedViews.workspaceId, actor.workspaceId),
          eq(savedViews.userId, actor.userId),
          eq(savedViews.recordType, type),
        ),
      )
      .orderBy(asc(sql`lower(${savedViews.name})`)),
  );
}

/** Saves a list's state under a name. Names are unique per person and list. */
export async function saveView(db: Db, actor: Member, input: unknown): Promise<SavedView> {
  assertCan(actor, "views.manage");
  const data = viewSave.parse(input);
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .insert(savedViews)
      .values({
        ...created(actor),
        userId: actor.userId,
        recordType: data.type,
        name: data.name,
        query: cleanViewQuery(data.query),
      })
      .returning(columns);
    return found(row, "view");
  });
}

/** Deletes one of the actor's own views. */
export async function deleteView(db: Db, actor: Member, input: unknown): Promise<void> {
  assertCan(actor, "views.manage");
  const { id } = viewDelete.parse(input);
  await asActor(db, actor, async (tx) => {
    const deleted = await tx
      .delete(savedViews)
      .where(and(eq(savedViews.id, id), eq(savedViews.userId, actor.userId)))
      .returning({ id: savedViews.id });
    found(deleted[0], "view");
  });
}
