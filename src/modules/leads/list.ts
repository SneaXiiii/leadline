import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { schema, type Db } from "@/db";
import type { LeadReview } from "@/db/schema";
import { requireRole } from "@/lib/auth/roles";
import type { AppUser } from "@/lib/auth/users";
import { UserError } from "@/lib/errors";

const { leads, users, memberships, sources, leadSourceLinks, leadViews } = schema;

/**
 * The lead list: one page of leads at a time, searched, filtered and sorted in the database,
 * so the browser never holds more than the rows on screen.
 */
export const SORT_KEYS = ["created", "name", "company", "status", "lastContacted"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const MAX_PAGE_SIZE = 200;
/** Filter value for "nobody owns this lead". */
export const UNASSIGNED = "none";

export interface LeadQuery {
  /** Free text, matched against name, company, email and phone. */
  q: string;
  status: string[];
  /** User ids, or UNASSIGNED. */
  owner: string[];
  /** Only leads whose phone or email needs review. */
  review: boolean;
  sourceId: string | null;
  sort: SortKey;
  dir: "asc" | "desc";
}

export const DEFAULT_QUERY: LeadQuery = {
  q: "",
  status: [],
  owner: [],
  review: false,
  sourceId: null,
  sort: "created",
  dir: "desc",
};

export interface LeadRow {
  id: string;
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  ownerId: string | null;
  ownerName: string | null;
  lastContactedAt: Date | null;
  createdAt: Date;
  custom: Record<string, unknown>;
  review: LeadReview;
}

export interface LeadPage {
  /** How many leads match the query in total. */
  total: number;
  offset: number;
  rows: LeadRow[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const strings = (value: unknown, max = 50): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [])
    .filter((item): item is string => typeof item === "string" && item.length > 0)
    .slice(0, max);

/** Turns anything (URL parameters, a saved view) into a valid query; bad parts fall back to defaults. */
export function normalizeQuery(input: unknown): LeadQuery {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const sort = SORT_KEYS.includes(raw.sort as SortKey) ? (raw.sort as SortKey) : DEFAULT_QUERY.sort;
  return {
    q: typeof raw.q === "string" ? raw.q.trim().slice(0, 200) : "",
    status: strings(raw.status),
    owner: strings(raw.owner).filter((id) => id === UNASSIGNED || UUID.test(id)),
    review: raw.review === true || raw.review === "true" || raw.review === "1",
    sourceId: typeof raw.sourceId === "string" && UUID.test(raw.sourceId) ? raw.sourceId : null,
    sort,
    dir: raw.dir === "asc" || raw.dir === "desc" ? raw.dir : sort === "created" ? "desc" : "asc",
  };
}

/** Reads a query from URL search parameters (`status` and `owner` may repeat). */
export function queryFromSearchParams(params: URLSearchParams): LeadQuery {
  return normalizeQuery({
    q: params.get("q") ?? "",
    status: params.getAll("status"),
    owner: params.getAll("owner"),
    review: params.get("review"),
    sourceId: params.get("sourceId"),
    sort: params.get("sort"),
    dir: params.get("dir"),
  });
}

export function queryToSearchParams(query: LeadQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  for (const status of query.status) params.append("status", status);
  for (const owner of query.owner) params.append("owner", owner);
  if (query.review) params.set("review", "1");
  if (query.sourceId) params.set("sourceId", query.sourceId);
  params.set("sort", query.sort);
  params.set("dir", query.dir);
  return params;
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

function conditions(workspaceId: string, query: LeadQuery): SQL {
  const all: (SQL | undefined)[] = [eq(leads.workspaceId, workspaceId)];

  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    const digits = query.q.replace(/\D/g, "");
    all.push(
      or(
        ilike(leads.name, pattern),
        ilike(leads.company, pattern),
        ilike(leads.email, pattern),
        // "0300 123" finds +92300123...: phones are stored without spaces or a leading zero.
        digits.length >= 3 && /^[\d\s()+.-]+$/.test(query.q)
          ? ilike(leads.phone, `%${digits.replace(/^0+/, "")}%`)
          : undefined,
      ),
    );
  }
  if (query.status.length > 0) all.push(inArray(leads.status, query.status));
  if (query.owner.length > 0) {
    const ids = query.owner.filter((id) => id !== UNASSIGNED);
    all.push(
      or(
        ids.length > 0 ? inArray(leads.ownerId, ids) : undefined,
        query.owner.includes(UNASSIGNED) ? isNull(leads.ownerId) : undefined,
      ),
    );
  }
  if (query.review) all.push(sql`${leads.review} <> '{}'::jsonb`);
  if (query.sourceId) {
    all.push(
      sql`exists (select 1 from ${leadSourceLinks}
                  where ${leadSourceLinks.leadId} = ${leads.id}
                    and ${leadSourceLinks.sourceId} = ${query.sourceId})`,
    );
  }
  return and(...all)!;
}

function ordering(query: LeadQuery): SQL[] {
  const direction = query.dir === "asc" ? asc : desc;
  const column = {
    created: leads.createdAt,
    name: leads.name,
    company: leads.company,
    status: leads.status,
    lastContacted: leads.lastContactedAt,
  }[query.sort];
  // Blank values go last whichever way the column is sorted; id makes the order stable.
  return [sql`${column} is null`, direction(column), asc(leads.id)];
}

/** One page of the lead list. Any workspace member can read it (task 3.2 narrows what reps see). */
export async function listLeads(
  db: Db,
  actor: AppUser | null,
  input: Partial<LeadQuery> & { offset?: number; limit?: number } = {},
): Promise<LeadPage> {
  const { workspaceId } = requireRole(actor, "rep").membership;
  const query = normalizeQuery(input);
  const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(input.limit) || 100)));
  const where = conditions(workspaceId, query);

  const [counted, rows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(leads)
      .where(where),
    db
      .select({
        id: leads.id,
        name: leads.name,
        company: leads.company,
        phone: leads.phone,
        email: leads.email,
        status: leads.status,
        ownerId: leads.ownerId,
        ownerName: users.name,
        lastContactedAt: leads.lastContactedAt,
        createdAt: leads.createdAt,
        custom: leads.custom,
        review: leads.review,
      })
      .from(leads)
      .leftJoin(users, eq(users.id, leads.ownerId))
      .where(where)
      .orderBy(...ordering(query))
      .limit(limit)
      .offset(offset),
  ]);
  return { total: counted[0].total, offset, rows };
}

export interface LeadFilterOptions {
  statuses: string[];
  owners: { id: string; name: string }[];
  sources: { id: string; name: string }[];
  /** Names of custom fields, for the column picker. */
  customFields: string[];
}

/** What the filter menus and the column picker offer. */
export async function leadFilterOptions(db: Db, actor: AppUser | null): Promise<LeadFilterOptions> {
  const { workspaceId } = requireRole(actor, "rep").membership;
  const [statuses, owners, sourceRows, customFields] = await Promise.all([
    db
      .selectDistinct({ status: leads.status })
      .from(leads)
      .where(eq(leads.workspaceId, workspaceId))
      .orderBy(asc(leads.status)),
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId))
      .orderBy(asc(users.name)),
    db
      .select({ id: sources.id, name: sources.name, columnMapping: sources.columnMapping })
      .from(sources)
      .where(eq(sources.workspaceId, workspaceId))
      .orderBy(desc(sources.createdAt)),
    // Looking at every lead's custom fields would slow down as the list grows; the newest
    // couple of thousand, plus every import's mapping below, covers what is in use.
    db.execute<{ key: string }>(
      sql`select distinct jsonb_object_keys(custom) as key
          from (select custom from ${leads} where ${leads.workspaceId} = ${workspaceId}
                order by ${leads.createdAt} desc limit 2000) recent`,
    ),
  ]);
  const custom = new Set(customFields.map((row) => row.key));
  for (const source of sourceRows) {
    for (const target of Object.values(source.columnMapping)) {
      if (target.startsWith("custom:")) custom.add(target.slice("custom:".length));
    }
  }
  return {
    statuses: statuses.map((row) => row.status),
    owners: owners.map((row) => ({ id: row.id, name: row.name ?? row.email })),
    sources: sourceRows.map(({ id, name }) => ({ id, name })),
    customFields: [...custom].sort((a, b) => a.localeCompare(b)),
  };
}

// ---------------------------------------------------------------------------------------------
// Saved views
// ---------------------------------------------------------------------------------------------

/** A saved lead list: the query plus which columns are shown, in order. */
export interface ViewConfig {
  query: LeadQuery;
  columns: string[];
}

export interface SavedView {
  id: string;
  name: string;
  config: ViewConfig;
}

export function normalizeViewConfig(input: unknown): ViewConfig {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    query: normalizeQuery(raw.query),
    columns: strings(raw.columns, 60).map((column) => column.slice(0, 80)),
  };
}

/** The signed-in user's own saved views, by name. */
export async function listViews(db: Db, actor: AppUser | null): Promise<SavedView[]> {
  const member = requireRole(actor, "rep");
  const rows = await db
    .select({ id: leadViews.id, name: leadViews.name, config: leadViews.config })
    .from(leadViews)
    .where(
      and(
        eq(leadViews.workspaceId, member.membership.workspaceId),
        eq(leadViews.userId, member.id),
      ),
    )
    .orderBy(asc(leadViews.name));
  return rows.map((row) => ({ ...row, config: normalizeViewConfig(row.config) }));
}

/** Saves the current list under a name. Saving under an existing name replaces that view. */
export async function saveView(
  db: Db,
  actor: AppUser | null,
  input: { name: string; config: unknown },
): Promise<SavedView> {
  const member = requireRole(actor, "rep");
  const name = input.name.trim();
  if (!name) throw new UserError("Give the view a name.");
  if (name.length > 60) throw new UserError("Keep the view name under 60 characters.");
  const config = normalizeViewConfig(input.config);
  const [row] = await db
    .insert(leadViews)
    .values({
      workspaceId: member.membership.workspaceId,
      userId: member.id,
      name,
      config: config as unknown as Record<string, unknown>,
    })
    .onConflictDoUpdate({
      target: [leadViews.workspaceId, leadViews.userId, leadViews.name],
      set: { config: config as unknown as Record<string, unknown> },
    })
    .returning({ id: leadViews.id, name: leadViews.name });
  return { ...row, config };
}

export async function deleteView(db: Db, actor: AppUser | null, viewId: string): Promise<void> {
  const member = requireRole(actor, "rep");
  if (!UUID.test(viewId)) return;
  await db
    .delete(leadViews)
    .where(
      and(
        eq(leadViews.id, viewId),
        eq(leadViews.workspaceId, member.membership.workspaceId),
        eq(leadViews.userId, member.id),
      ),
    );
}

// ---------------------------------------------------------------------------------------------
// One lead
// ---------------------------------------------------------------------------------------------

export interface LeadDetail extends LeadRow {
  timezone: string | null;
  ownerEmail: string | null;
  updatedAt: Date;
  /** Where the lead came from: one entry per file or sheet it is linked to. */
  origins: {
    sourceId: string;
    sourceName: string;
    kind: (typeof schema.sourceKind.enumValues)[number];
    tab: string | null;
    rowNumber: number | null;
    importedAt: Date;
  }[];
}

/** Everything about one lead, or null when it isn't in the user's workspace. */
export async function getLead(
  db: Db,
  actor: AppUser | null,
  leadId: string,
): Promise<LeadDetail | null> {
  const { workspaceId } = requireRole(actor, "rep").membership;
  if (!UUID.test(leadId)) return null;
  const [lead] = await db
    .select({
      id: leads.id,
      name: leads.name,
      company: leads.company,
      phone: leads.phone,
      email: leads.email,
      status: leads.status,
      ownerId: leads.ownerId,
      ownerName: users.name,
      ownerEmail: users.email,
      timezone: leads.timezone,
      lastContactedAt: leads.lastContactedAt,
      createdAt: leads.createdAt,
      updatedAt: leads.updatedAt,
      custom: leads.custom,
      review: leads.review,
    })
    .from(leads)
    .leftJoin(users, eq(users.id, leads.ownerId))
    .where(and(eq(leads.id, leadId), eq(leads.workspaceId, workspaceId)));
  if (!lead) return null;

  const origins = await db
    .select({
      sourceId: sources.id,
      sourceName: sources.name,
      kind: sources.kind,
      tab: sources.tab,
      rowNumber: leadSourceLinks.rowNumber,
      importedAt: leadSourceLinks.createdAt,
    })
    .from(leadSourceLinks)
    .innerJoin(sources, eq(sources.id, leadSourceLinks.sourceId))
    .where(eq(leadSourceLinks.leadId, lead.id))
    .orderBy(asc(leadSourceLinks.createdAt));
  return { ...lead, origins };
}
