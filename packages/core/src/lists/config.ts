import { notArchived, schema, type Transaction } from "@leadline/db";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { ListType } from "../schemas/lists.ts";

const { accounts, casePriorities, caseStatuses, cases, contacts, deals, leads, pipelineStages } =
  schema;

export type ListRow = Record<string, unknown> & { id: string };

export interface SortDef {
  /** Never null, so keyset paging works. */
  expr: SQL;
  /** How to read a cursor value back for comparison. */
  type: "text" | "timestamptz" | "numeric";
}

export interface FilterDef {
  label: string;
  /** Built-in choices; filters without them get their choices from `options`. */
  choices?: readonly { value: string; label: string }[];
  where: (values: string[]) => SQL | undefined;
  /** Choices read from the workspace (stages, statuses, distinct values). */
  options?: (tx: Transaction, workspaceId: string) => Promise<{ value: string; label: string }[]>;
}

export interface ListConfig {
  idColumn: SQL;
  workspaceColumn: SQL;
  archivedColumn: SQL;
  /** The jsonb column holding custom field values (task 2.8). */
  customFieldsColumn: SQL;
  search: (pattern: string, digits: string | null) => SQL;
  filters: Record<string, FilterDef>;
  sorts: Record<string, SortDef>;
  defaultSort: { field: string; dir: "asc" | "desc" };
  /** Runs the select with the given conditions; `sortKey` is selected as `_sort`. */
  run: (
    tx: Transaction,
    q: { where: SQL | undefined; orderBy: SQL[]; limit: number; sortKey: SQL },
  ) => Promise<ListRow[]>;
  count: (tx: Transaction, where: SQL | undefined) => Promise<number>;
}

const label = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
const choices = (values: readonly string[]) =>
  values.map((value) => ({ value, label: label(value) }));
/** `column in (values…)`, or no condition when no values are chosen. */
const anyOf = (column: SQL, values: string[]) =>
  values.length
    ? sql`${column} in (${sql.join(
        values.map((v) => sql`${v}`),
        sql`, `,
      )})`
    : undefined;
const uuids = (values: string[]) => values.filter((v) => /^[0-9a-f-]{36}$/i.test(v));
const lowerText = (expr: unknown) => sql`lower(coalesce(${expr}, ''))`;
const distinctOptions =
  (column: SQL, table: unknown, workspaceColumn: unknown) =>
  async (tx: Transaction, workspaceId: string) => {
    const rows = await tx.execute<{ value: string }>(
      sql`select distinct ${column} as value from ${table}
          where ${workspaceColumn} = ${workspaceId} and archived_at is null and ${column} is not null
          order by 1 limit 100`,
    );
    return rows.map((r) => ({ value: r.value, label: r.value }));
  };
async function countOf(tx: Transaction, table: unknown, where: SQL | undefined): Promise<number> {
  const rows = await tx.execute<{ n: number }>(
    sql`select count(*)::int as n from ${table} ${where ? sql`where ${where}` : sql``}`,
  );
  return rows[0]?.n ?? 0;
}

const { memberships, users } = schema;

/** The owner's name (or email when they haven't set one), for the Owner column (task 5.1). */
const ownerName = (column: SQL) =>
  sql<string | null>`(select coalesce(nullif(${users.fullName}, ''), ${users.email})
    from ${users} where ${users.id} = ${column})`;

/** Filter by owner: the workspace's people as choices. */
const ownerFilter = (column: SQL): FilterDef => ({
  label: "Owner",
  where: (values) => anyOf(sql`${column}::text`, uuids(values)),
  options: async (tx, workspaceId) => {
    const rows = await tx
      .select({
        value: users.id,
        label: sql<string>`coalesce(nullif(${users.fullName}, ''), ${users.email})`,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId))
      .orderBy(asc(users.fullName), asc(users.email));
    return rows;
  },
});

const contactName = sql`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`;
const leadName = sql`btrim(${leads.firstName} || ' ' || ${leads.lastName})`;

const contactList: ListConfig = {
  idColumn: sql`${contacts.id}`,
  workspaceColumn: sql`${contacts.workspaceId}`,
  archivedColumn: sql`${contacts.archivedAt}`,
  customFieldsColumn: sql`${contacts.customFields}`,
  search: (p, digits) =>
    sql`(${contactName} ilike ${p} or ${contacts.emailNormalized} ilike ${p}
         or ${contacts.title} ilike ${p}
         ${digits ? sql`or ${contacts.phoneE164} like ${`%${digits}%`}` : sql``})`,
  filters: {
    owner: ownerFilter(sql`${contacts.ownerId}`),
    stage: {
      label: "Stage",
      choices: choices(["lead", "prospect", "customer", "former_customer"]),
      where: (v) => anyOf(sql`${contacts.lifecycleStage}::text`, v),
    },
    phone: {
      label: "Phone",
      choices: [
        { value: "ok", label: "Has a phone" },
        { value: "missing", label: "No phone" },
        { value: "invalid", label: "Needs checking" },
      ],
      where: (v) => {
        const parts = [
          v.includes("ok") ? sql`${contacts.phoneE164} is not null` : undefined,
          v.includes("missing") ? sql`${contacts.phoneRaw} is null` : undefined,
          v.includes("invalid") ? sql`${contacts.phoneInvalid}` : undefined,
        ].filter((p): p is SQL => p !== undefined);
        return parts.length ? sql`(${sql.join(parts, sql` or `)})` : undefined;
      },
    },
  },
  sorts: {
    name: {
      expr: lowerText(sql`${contacts.lastName} || ' ' || ${contacts.firstName}`),
      type: "text",
    },
    email: { expr: lowerText(contacts.emailNormalized), type: "text" },
    company: { expr: lowerText(accounts.name), type: "text" },
    stage: { expr: sql`${contacts.lifecycleStage}::text`, type: "text" },
    created: { expr: sql`${contacts.createdAt}`, type: "timestamptz" },
    updated: { expr: sql`${contacts.updatedAt}`, type: "timestamptz" },
  },
  defaultSort: { field: "name", dir: "asc" },
  run: (tx, q) =>
    tx
      .select({
        id: contacts.id,
        ownerId: contacts.ownerId,
        owner: ownerName(sql`${contacts.ownerId}`),
        name: contactName,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        email: contacts.email,
        phone: sql<string | null>`coalesce(${contacts.phoneE164}, ${contacts.phoneRaw})`,
        phoneInvalid: contacts.phoneInvalid,
        title: contacts.title,
        company: accounts.name,
        accountId: contacts.accountId,
        stage: contacts.lifecycleStage,
        created: contacts.createdAt,
        updated: contacts.updatedAt,
        customFields: contacts.customFields,
        _sort: sql<string>`${q.sortKey}::text`,
      })
      .from(contacts)
      .leftJoin(accounts, eq(accounts.id, contacts.accountId))
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit),
  count: (tx, where) =>
    countOf(
      tx,
      sql`${contacts} left join ${accounts} on ${accounts.id} = ${contacts.accountId}`,
      where,
    ),
};

const accountList: ListConfig = {
  idColumn: sql`${accounts.id}`,
  workspaceColumn: sql`${accounts.workspaceId}`,
  archivedColumn: sql`${accounts.archivedAt}`,
  customFieldsColumn: sql`${accounts.customFields}`,
  search: (p, digits) =>
    sql`(${accounts.name} ilike ${p} or ${accounts.domain} ilike ${p} or ${accounts.city} ilike ${p}
         ${digits ? sql`or ${accounts.phoneE164} like ${`%${digits}%`}` : sql``})`,
  filters: {
    owner: ownerFilter(sql`${accounts.ownerId}`),
    industry: {
      label: "Industry",
      where: (v) => anyOf(sql`${accounts.industry}`, v),
      options: distinctOptions(sql`industry`, accounts, sql`workspace_id`),
    },
    city: {
      label: "City",
      where: (v) => anyOf(sql`${accounts.city}`, v),
      options: distinctOptions(sql`city`, accounts, sql`workspace_id`),
    },
  },
  sorts: {
    name: { expr: lowerText(accounts.name), type: "text" },
    industry: { expr: lowerText(accounts.industry), type: "text" },
    city: { expr: lowerText(accounts.city), type: "text" },
    created: { expr: sql`${accounts.createdAt}`, type: "timestamptz" },
  },
  defaultSort: { field: "name", dir: "asc" },
  run: (tx, q) =>
    tx
      .select({
        id: accounts.id,
        ownerId: accounts.ownerId,
        owner: ownerName(sql`${accounts.ownerId}`),
        name: accounts.name,
        domain: accounts.domain,
        industry: accounts.industry,
        city: accounts.city,
        country: accounts.country,
        phone: sql<string | null>`coalesce(${accounts.phoneE164}, ${accounts.phoneRaw})`,
        created: accounts.createdAt,
        customFields: accounts.customFields,
        _sort: sql<string>`${q.sortKey}::text`,
      })
      .from(accounts)
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit),
  count: (tx, where) => countOf(tx, accounts, where),
};

const leadList: ListConfig = {
  idColumn: sql`${leads.id}`,
  workspaceColumn: sql`${leads.workspaceId}`,
  archivedColumn: sql`${leads.archivedAt}`,
  customFieldsColumn: sql`${leads.customFields}`,
  search: (p, digits) =>
    sql`(${leadName} ilike ${p} or ${leads.companyName} ilike ${p} or ${leads.emailNormalized} ilike ${p}
         ${digits ? sql`or ${leads.phoneE164} like ${`%${digits}%`}` : sql``})`,
  filters: {
    owner: ownerFilter(sql`${leads.ownerId}`),
    status: {
      label: "Status",
      choices: choices(["new", "contacted", "qualified", "unqualified", "converted"]),
      where: (v) => anyOf(sql`${leads.status}::text`, v),
    },
    source: {
      label: "Source",
      where: (v) => anyOf(sql`${leads.source}`, v),
      options: distinctOptions(sql`source`, leads, sql`workspace_id`),
    },
  },
  sorts: {
    name: { expr: lowerText(sql`${leads.lastName} || ' ' || ${leads.firstName}`), type: "text" },
    company: { expr: lowerText(leads.companyName), type: "text" },
    status: { expr: sql`${leads.status}::text`, type: "text" },
    created: { expr: sql`${leads.createdAt}`, type: "timestamptz" },
  },
  defaultSort: { field: "created", dir: "desc" },
  run: (tx, q) =>
    tx
      .select({
        id: leads.id,
        ownerId: leads.ownerId,
        owner: ownerName(sql`${leads.ownerId}`),
        name: leadName,
        firstName: leads.firstName,
        lastName: leads.lastName,
        company: leads.companyName,
        email: leads.email,
        phone: sql<string | null>`coalesce(${leads.phoneE164}, ${leads.phoneRaw})`,
        source: leads.source,
        status: leads.status,
        created: leads.createdAt,
        customFields: leads.customFields,
        _sort: sql<string>`${q.sortKey}::text`,
      })
      .from(leads)
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit),
  count: (tx, where) => countOf(tx, leads, where),
};

const dealList: ListConfig = {
  idColumn: sql`${deals.id}`,
  workspaceColumn: sql`${deals.workspaceId}`,
  archivedColumn: sql`${deals.archivedAt}`,
  customFieldsColumn: sql`${deals.customFields}`,
  search: (p) => sql`(${deals.name} ilike ${p} or ${accounts.name} ilike ${p})`,
  filters: {
    owner: ownerFilter(sql`${deals.ownerId}`),
    stage: {
      label: "Stage",
      where: (v) => {
        const ids = uuids(v);
        return ids.length ? inArray(deals.stageId, ids) : undefined;
      },
      options: async (tx, workspaceId) =>
        (
          await tx
            .select({ value: pipelineStages.id, label: pipelineStages.name })
            .from(pipelineStages)
            .where(and(eq(pipelineStages.workspaceId, workspaceId), notArchived(pipelineStages)))
            .orderBy(asc(pipelineStages.position))
        ).map((r) => ({ value: r.value, label: r.label })),
    },
    state: {
      label: "Open or closed",
      choices: choices(["open", "won", "lost"]),
      where: (v) => anyOf(sql`${pipelineStages.kind}::text`, v),
    },
  },
  sorts: {
    name: { expr: lowerText(deals.name), type: "text" },
    amount: { expr: sql`coalesce(${deals.amountMinor}, -1)`, type: "numeric" },
    close: { expr: sql`coalesce(${deals.expectedCloseDate}, '9999-12-31')::text`, type: "text" },
    stage: { expr: sql`${pipelineStages.position}`, type: "numeric" },
    created: { expr: sql`${deals.createdAt}`, type: "timestamptz" },
  },
  defaultSort: { field: "created", dir: "desc" },
  run: (tx, q) =>
    tx
      .select({
        id: deals.id,
        ownerId: deals.ownerId,
        owner: ownerName(sql`${deals.ownerId}`),
        name: deals.name,
        company: accounts.name,
        contact: sql<string | null>`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`,
        stage: pipelineStages.name,
        state: pipelineStages.kind,
        amountMinor: deals.amountMinor,
        currency: deals.currency,
        close: deals.expectedCloseDate,
        created: deals.createdAt,
        customFields: deals.customFields,
        _sort: sql<string>`${q.sortKey}::text`,
      })
      .from(deals)
      .leftJoin(accounts, eq(accounts.id, deals.accountId))
      .leftJoin(contacts, eq(contacts.id, deals.contactId))
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit),
  count: (tx, where) =>
    countOf(
      tx,
      sql`${deals} left join ${accounts} on ${accounts.id} = ${deals.accountId}
          join ${pipelineStages} on ${pipelineStages.id} = ${deals.stageId}`,
      where,
    ),
};

const caseList: ListConfig = {
  idColumn: sql`${cases.id}`,
  workspaceColumn: sql`${cases.workspaceId}`,
  archivedColumn: sql`${cases.archivedAt}`,
  customFieldsColumn: sql`${cases.customFields}`,
  search: (p) =>
    sql`(${cases.subject} ilike ${p} or ${accounts.name} ilike ${p}
         or btrim(${contacts.firstName} || ' ' || ${contacts.lastName}) ilike ${p})`,
  filters: {
    owner: ownerFilter(sql`${cases.ownerId}`),
    status: {
      label: "Status",
      where: (v) => {
        const ids = uuids(v);
        return ids.length ? inArray(cases.statusId, ids) : undefined;
      },
      options: async (tx, workspaceId) =>
        tx
          .select({ value: caseStatuses.id, label: caseStatuses.name })
          .from(caseStatuses)
          .where(and(eq(caseStatuses.workspaceId, workspaceId), notArchived(caseStatuses)))
          .orderBy(asc(caseStatuses.position)),
    },
    priority: {
      label: "Priority",
      where: (v) => {
        const ids = uuids(v);
        return ids.length ? inArray(cases.priorityId, ids) : undefined;
      },
      options: async (tx, workspaceId) =>
        tx
          .select({ value: casePriorities.id, label: casePriorities.name })
          .from(casePriorities)
          .where(and(eq(casePriorities.workspaceId, workspaceId), notArchived(casePriorities)))
          .orderBy(asc(casePriorities.position)),
    },
    state: {
      label: "Open or closed",
      choices: choices(["open", "closed"]),
      where: (v) => anyOf(sql`${caseStatuses.kind}::text`, v),
    },
  },
  sorts: {
    subject: { expr: lowerText(cases.subject), type: "text" },
    priority: { expr: sql`${casePriorities.position}`, type: "numeric" },
    status: { expr: sql`${caseStatuses.position}`, type: "numeric" },
    created: { expr: sql`${cases.createdAt}`, type: "timestamptz" },
  },
  defaultSort: { field: "created", dir: "desc" },
  run: (tx, q) =>
    tx
      .select({
        id: cases.id,
        ownerId: cases.ownerId,
        owner: ownerName(sql`${cases.ownerId}`),
        subject: cases.subject,
        contact: sql<string | null>`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`,
        company: accounts.name,
        status: caseStatuses.name,
        state: caseStatuses.kind,
        priority: casePriorities.name,
        created: cases.createdAt,
        customFields: cases.customFields,
        _sort: sql<string>`${q.sortKey}::text`,
      })
      .from(cases)
      .leftJoin(contacts, eq(contacts.id, cases.contactId))
      .leftJoin(accounts, eq(accounts.id, cases.accountId))
      .innerJoin(caseStatuses, eq(caseStatuses.id, cases.statusId))
      .innerJoin(casePriorities, eq(casePriorities.id, cases.priorityId))
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit),
  count: (tx, where) =>
    countOf(
      tx,
      sql`${cases} left join ${contacts} on ${contacts.id} = ${cases.contactId}
          left join ${accounts} on ${accounts.id} = ${cases.accountId}
          join ${caseStatuses} on ${caseStatuses.id} = ${cases.statusId}
          join ${casePriorities} on ${casePriorities.id} = ${cases.priorityId}`,
      where,
    ),
};

export const LISTS: Record<ListType, ListConfig> = {
  contact: contactList,
  account: accountList,
  lead: leadList,
  deal: dealList,
  case: caseList,
};
