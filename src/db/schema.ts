// Row-level security is on for every table so Supabase's public data API can't read them.
// The app connects as the database owner, which bypasses it; task 3.2 adds per-role policies.

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const membershipRole = pgEnum("membership_role", ["admin", "manager", "rep"]);

/** A company or team. Every other table hangs off a workspace. */
export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** ISO country code (PK, US...) used to read phone numbers written without a country code. */
    defaultCountry: text("default_country"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("workspaces_default_country_iso", sql`${table.defaultCountry} ~ '^[A-Z]{2}$'`)],
).enableRLS();

/** A person. `id` is the Supabase Auth user id, so it has no default. */
export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** A user's role in a workspace. One row per user per workspace. */
export const memberships = pgTable(
  "memberships",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
).enableRLS();

/**
 * An invitation for an email address to join a workspace with a role. It becomes a membership
 * when the person signs in with that email and accepts.
 */
export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Always lowercase. */
    email: text("email").notNull(),
    role: membershipRole("role").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (table) => [
    check("workspace_invites_email_lowercase", sql`${table.email} = lower(${table.email})`),
    // One pending invite per email per workspace.
    uniqueIndex("workspace_invites_one_pending_per_email")
      .on(table.workspaceId, table.email)
      .where(sql`${table.acceptedAt} is null`),
  ],
).enableRLS();

/** Unfinished features switched on for one workspace. Flags without a row are off. */
export const featureFlags = pgTable(
  "feature_flags",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    flag: text("flag").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.flag] })],
).enableRLS();

/**
 * Dev tools state that the web app and the worker must agree on, such as how far the fake
 * clock has been moved. Always empty in production.
 */
export const devState = pgTable("dev_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

// ---------------------------------------------------------------------------------------------
// Leads and everything that hangs off a lead.
//
// Child tables point at their lead (and source) with a two-column key that includes
// workspace_id, so the database itself refuses a row that mixes two workspaces.
// ---------------------------------------------------------------------------------------------

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });

/** A phone or email cell that needs a person: what was typed and why it was refused. */
export interface FieldProblem {
  raw: string;
  problem: string;
}
export type LeadReview = { phone?: FieldProblem; email?: FieldProblem };

export const sourceKind = pgEnum("source_kind", [
  "google_sheet",
  "excel_online",
  "upload_xlsx",
  "upload_csv",
]);
export const activityType = pgEnum("activity_type", [
  "call",
  "email",
  "status_change",
  "note",
  "import",
  "merge",
]);
export const importStatus = pgEnum("import_status", [
  /** The browser is still sending the file. */
  "uploading",
  /** The file is in and read; waiting for the user to map columns. */
  "ready",
  "queued",
  "running",
  "done",
  "failed",
]);
export const taskKind = pgEnum("task_kind", ["callback", "follow_up"]);
export const taskStatus = pgEnum("task_status", ["open", "done", "cancelled"]);
export const syncJobStatus = pgEnum("sync_job_status", ["pending", "running", "done", "failed"]);
export const syncConflictStatus = pgEnum("sync_conflict_status", ["open", "resolved"]);
export const syncConflictResolution = pgEnum("sync_conflict_resolution", ["crm", "sheet"]);

/** A connected sheet or an uploaded file, with its column mapping and sync state. */
export const sources = pgTable(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    kind: sourceKind("kind").notNull(),
    name: text("name").notNull(),
    /** Google spreadsheet id, Graph drive item id, or the storage path of an upload. */
    externalId: text("external_id"),
    tab: text("tab"),
    /** Sheet column header -> lead field (or custom field name). */
    columnMapping: jsonb("column_mapping").$type<Record<string, string>>().notNull().default({}),
    /** 1-based row of the header in the file or sheet. */
    headerRow: integer("header_row"),
    syncState: jsonb("sync_state").$type<Record<string, unknown>>().notNull().default({}),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [unique("sources_workspace_id_id_unique").on(table.workspaceId, table.id)],
).enableRLS();

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    name: text("name"),
    company: text("company"),
    /** E.164, e.g. +923001234567. */
    phone: text("phone"),
    /** Always lowercase. */
    email: text("email"),
    status: text("status").notNull().default("New"),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    /** IANA name, e.g. Asia/Karachi. Callbacks are scheduled in the lead's timezone. */
    timezone: text("timezone"),
    /** Sheet columns that aren't mapped to a core field. */
    custom: jsonb("custom").$type<Record<string, unknown>>().notNull().default({}),
    /**
     * Phone or email values that couldn't be cleaned up, kept as typed for a person to fix.
     * Empty when there is nothing to review.
     */
    review: jsonb("review").$type<LeadReview>().notNull().default({}),
    /** Goes up by one on every field save; a save with a stale version is refused. */
    version: integer("version").notNull().default(1),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("leads_workspace_id_id_unique").on(table.workspaceId, table.id),
    check("leads_phone_e164", sql`${table.phone} ~ '^[+][1-9][0-9]{6,14}$'`),
    check("leads_email_lowercase", sql`${table.email} = lower(${table.email})`),
    check("leads_status_not_blank", sql`length(trim(${table.status})) > 0`),
    check("leads_custom_is_object", sql`jsonb_typeof(${table.custom}) = 'object'`),
    check("leads_version_positive", sql`${table.version} >= 1`),
    check("leads_review_is_object", sql`jsonb_typeof(${table.review}) = 'object'`),
    index("leads_workspace_created_idx").on(table.workspaceId, table.createdAt.desc(), table.id),
    index("leads_workspace_name_idx").on(table.workspaceId, table.name, table.id),
    index("leads_needs_review_idx")
      .on(table.workspaceId)
      .where(sql`${table.review} <> '{}'::jsonb`),
    index("leads_workspace_status_idx").on(table.workspaceId, table.status),
    index("leads_workspace_owner_idx").on(table.workspaceId, table.ownerId),
    index("leads_workspace_phone_idx").on(table.workspaceId, table.phone),
    index("leads_workspace_email_idx").on(table.workspaceId, table.email),
  ],
).enableRLS();

/** Which sheet row a lead came from. `crm_id` is the value in the sheet's hidden column. */
export const leadSourceLinks = pgTable(
  "lead_source_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    sourceId: uuid("source_id").notNull(),
    crmId: uuid("crm_id").notNull().defaultRandom(),
    /** Hash of the row's cells at the last sync, to spot edits made in the sheet. */
    rowHash: text("row_hash"),
    /** 1-based row in the file or sheet when the lead was imported. Rows move; crm_id doesn't. */
    rowNumber: integer("row_number"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "lead_source_links_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "lead_source_links_source_fk",
      columns: [table.workspaceId, table.sourceId],
      foreignColumns: [sources.workspaceId, sources.id],
    }).onDelete("cascade"),
    unique("lead_source_links_source_crm_id_unique").on(table.sourceId, table.crmId),
    unique("lead_source_links_source_lead_unique").on(table.sourceId, table.leadId),
    index("lead_source_links_lead_idx").on(table.leadId),
  ],
).enableRLS();

/**
 * Append-only history of what happened to a lead. Rows are never changed: a trigger
 * (see the `activities_append_only` migration) refuses every UPDATE.
 */
export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    /** Null for things the system did, such as an import. */
    actorId: uuid("actor_id").references(() => users.id),
    type: activityType("type").notNull(),
    /** Details that depend on the type: call outcome, old and new status, email subject... */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "activities_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    check("activities_data_is_object", sql`jsonb_typeof(${table.data}) = 'object'`),
    index("activities_lead_occurred_idx").on(table.leadId, table.occurredAt.desc()),
  ],
).enableRLS();

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Soft delete: the note is hidden but kept. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "notes_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    check("notes_body_not_blank", sql`length(trim(${table.body})) > 0`),
    index("notes_lead_idx").on(table.leadId, table.createdAt.desc()),
  ],
).enableRLS();

/** Follow-ups and callbacks. */
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    assigneeId: uuid("assignee_id")
      .notNull()
      .references(() => users.id),
    kind: taskKind("kind").notNull(),
    status: taskStatus("status").notNull().default("open"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    /** The lead's IANA timezone when the task was booked. */
    timezone: text("timezone").notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "tasks_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    // A lead can have only one open callback at a time.
    uniqueIndex("tasks_one_open_callback_per_lead")
      .on(table.leadId)
      .where(sql`${table.kind} = 'callback' and ${table.status} = 'open'`),
    index("tasks_assignee_due_idx").on(table.assigneeId, table.status, table.dueAt),
  ],
).enableRLS();

/** Outbound queue: changes waiting to be written to a sheet. */
export const syncJobs = pgTable(
  "sync_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    sourceId: uuid("source_id").notNull(),
    leadId: uuid("lead_id").notNull(),
    status: syncJobStatus("status").notNull().default("pending"),
    /** Lead field -> value to write. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "sync_jobs_source_fk",
      columns: [table.workspaceId, table.sourceId],
      foreignColumns: [sources.workspaceId, sources.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "sync_jobs_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    check("sync_jobs_attempts_not_negative", sql`${table.attempts} >= 0`),
    check("sync_jobs_payload_is_object", sql`jsonb_typeof(${table.payload}) = 'object'`),
    index("sync_jobs_queue_idx").on(table.sourceId, table.status, table.runAfter),
  ],
).enableRLS();

/** A cell that changed on both sides since the last sync, waiting for a manager to pick. */
export const syncConflicts = pgTable(
  "sync_conflicts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    sourceId: uuid("source_id").notNull(),
    leadId: uuid("lead_id").notNull(),
    field: text("field").notNull(),
    crmValue: text("crm_value"),
    sheetValue: text("sheet_value"),
    status: syncConflictStatus("status").notNull().default("open"),
    resolution: syncConflictResolution("resolution"),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "sync_conflicts_source_fk",
      columns: [table.workspaceId, table.sourceId],
      foreignColumns: [sources.workspaceId, sources.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "sync_conflicts_lead_fk",
      columns: [table.workspaceId, table.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
    check(
      "sync_conflicts_resolution_matches_status",
      sql`(${table.status} = 'resolved') = (${table.resolution} is not null)`,
    ),
    // Only one open conflict per cell.
    uniqueIndex("sync_conflicts_one_open_per_cell")
      .on(table.sourceId, table.leadId, table.field)
      .where(sql`${table.status} = 'open'`),
  ],
).enableRLS();

/**
 * One run of bringing a file or sheet in: the upload, what was found in it, how its columns
 * were mapped, and how the import went.
 */
export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    /** Set once the import starts and its source row exists. */
    sourceId: uuid("source_id"),
    kind: sourceKind("kind").notNull(),
    fileName: text("file_name").notNull(),
    /** Storage path of the uploaded file, or the id of the live sheet. */
    externalId: text("external_id").notNull(),
    sizeBytes: integer("size_bytes"),
    status: importStatus("status").notNull().default("uploading"),
    tabs: jsonb("tabs").$type<string[]>().notNull().default([]),
    tab: text("tab"),
    headerRow: integer("header_row"),
    headers: jsonb("headers").$type<string[]>().notNull().default([]),
    /** The first few rows under the header, for the mapping screen. */
    sampleRows: jsonb("sample_rows").$type<string[][]>().notNull().default([]),
    /** Sheet column header -> lead field, "custom:<name>" or "skip". */
    columnMapping: jsonb("column_mapping").$type<Record<string, string>>().notNull().default({}),
    defaultCountry: text("default_country"),
    totalRows: integer("total_rows"),
    processedRows: integer("processed_rows").notNull().default(0),
    importedRows: integer("imported_rows").notNull().default(0),
    skippedRows: integer("skipped_rows").notNull().default(0),
    /** Imported leads whose phone or email needs review. */
    flaggedRows: integer("flagged_rows").notNull().default(0),
    error: text("error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "imports_source_fk",
      columns: [table.workspaceId, table.sourceId],
      foreignColumns: [sources.workspaceId, sources.id],
    }).onDelete("cascade"),
    check("imports_default_country_iso", sql`${table.defaultCountry} ~ '^[A-Z]{2}$'`),
    check(
      "imports_counts_not_negative",
      sql`${table.processedRows} >= 0 and ${table.importedRows} >= 0 and ${table.skippedRows} >= 0 and ${table.flaggedRows} >= 0`,
    ),
    index("imports_workspace_created_idx").on(table.workspaceId, table.createdAt.desc()),
  ],
).enableRLS();

/** A phone or email that several leads share, which someone has said is not a duplicate. */
export const duplicateDismissals = pgTable(
  "duplicate_dismissals",
  {
    workspaceId: workspaceId(),
    /** "phone" or "email". */
    field: text("field").notNull(),
    value: text("value").notNull(),
    dismissedBy: uuid("dismissed_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.field, table.value] }),
    check("duplicate_dismissals_field", sql`${table.field} in ('phone', 'email')`),
  ],
).enableRLS();

/** A saved lead list: search, filters, sort and visible columns, kept per person. */
export const leadViews = pgTable(
  "lead_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: workspaceId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("lead_views_user_name_unique").on(table.workspaceId, table.userId, table.name),
    check("lead_views_name_not_blank", sql`length(trim(${table.name})) > 0`),
    check("lead_views_config_is_object", sql`jsonb_typeof(${table.config}) = 'object'`),
  ],
).enableRLS();
