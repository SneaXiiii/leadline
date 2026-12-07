import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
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
import { authUsers } from "drizzle-orm/supabase";
import { newId } from "./ids.ts";

// Conventions (CLAUDE.md): app-generated UUIDv7 ids, timestamptz in UTC, workspace_id on every
// business table, created/updated by and at, `version` where people edit. Row-level security and
// its policies are hand-written SQL migrations (see migrations/0002_rls_and_auth.sql).

export const membershipRole = pgEnum("membership_role", ["admin", "manager", "member"]);
export type MembershipRole = (typeof membershipRole.enumValues)[number];

const id = () =>
  uuid()
    .primaryKey()
    .$defaultFn(() => newId());

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** A person who can sign in. One row per Supabase Auth account, kept in sync by a trigger. */
export const users = pgTable(
  "users",
  {
    id: uuid()
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    email: text().notNull(),
    fullName: text().notNull().default(""),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_key").on(sql`lower(${t.email})`)],
);

const authorship = {
  createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid().references(() => users.id, { onDelete: "set null" }),
};

/** A company using Leadline. Every business row belongs to exactly one workspace. */
export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    name: text().notNull(),
    /** ISO 3166 country used to read phone numbers written without a country code. */
    defaultCountry: text().notNull().default("PK"),
    /** IANA timezone for "today" and due dates when a contact has none of their own. */
    timezone: text().notNull().default("Asia/Karachi"),
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
  },
  (t) => [
    check("workspaces_name_not_blank", sql`btrim(${t.name}) <> ''`),
    check("workspaces_default_country_iso", sql`${t.defaultCountry} ~ '^[A-Z]{2}$'`),
  ],
);

const workspaceId = () =>
  uuid()
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });

/** Who belongs to a workspace, and with which role. */
export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: membershipRole().notNull(),
    /** The manager this person reports to (task 5.2): their team is everyone who has them here. */
    managerId: uuid().references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
  },
  (t) => [
    unique("memberships_workspace_user_key").on(t.workspaceId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

/** An invitation to join a workspace with a role. Open until accepted, revoked or expired. */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    workspaceId: workspaceId(),
    email: text().notNull(),
    role: membershipRole().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    ...timestamps,
    ...authorship,
  },
  (t) => [
    check("invitations_email_valid", sql`position('@' in ${t.email}) > 1`),
    uniqueIndex("invitations_open_email_key")
      .on(t.workspaceId, sql`lower(${t.email})`)
      .where(sql`accepted_at is null and revoked_at is null`),
  ],
);

/** Every change, with old and new values. Append-only: the app role can't update or delete. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    workspaceId: workspaceId(),
    actorId: uuid().references(() => users.id, { onDelete: "set null" }),
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: uuid(),
    oldValues: jsonb().$type<Record<string, unknown>>(),
    newValues: jsonb().$type<Record<string, unknown>>(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
    index("audit_log_workspace_entity_idx").on(t.workspaceId, t.entityType, t.entityId),
  ],
);
// ---------------------------------------------------------------------------------------------
// Stage 2: core records. Every record table has the standard columns, soft delete (archived_at),
// composite foreign keys that include workspace_id (a record can never point into another
// workspace), and indexes led by workspace_id.

/** Columns every record (and settings) table carries. */
const recordColumns = () => ({
  id: id(),
  workspaceId: workspaceId(),
  ...timestamps,
  ...authorship,
  version: integer().notNull().default(1),
  archivedAt: timestamp({ withTimezone: true }),
});

const customFields = () => jsonb().$type<Record<string, unknown>>().notNull().default({});

const notBlank = (name: string, column: unknown) => check(name, sql`btrim(${column}) <> ''`);
const e164 = (name: string, column: unknown) =>
  check(name, sql`${column} is null or ${column} ~ '^\\+[1-9][0-9]{6,14}$'`);
const isoCountry = (name: string, column: unknown) =>
  check(name, sql`${column} is null or ${column} ~ '^[A-Z]{2}$'`);
const emailShape = (name: string, column: unknown) =>
  check(name, sql`${column} is null or ${column} ~ '^[^@\\s]+@[^@\\s]+$'`);

export const recordType = pgEnum("record_type", ["contact", "account", "lead", "deal", "case"]);
export type RecordType = (typeof recordType.enumValues)[number];

/** Phone columns: what was typed, the E.164 form, an optional per-record country, and a flag. */
const phoneColumns = () => ({
  phoneRaw: text(),
  phoneE164: text("phone_e164"),
  /** Overrides the workspace default country when reading phoneRaw. */
  phoneCountry: text(),
  /** True when phoneRaw couldn't be read as one valid number; a person should check it. */
  phoneInvalid: boolean().notNull().default(false),
});

/** When someone was last in touch with this record, and how (set by the activity service). */
const lastContact = () => ({
  lastContactedAt: timestamp({ withTimezone: true }),
  lastInteractionType: text(),
});

export const accounts = pgTable(
  "accounts",
  {
    ...recordColumns(),
    /** Who the record belongs to (task 5.1): the creator unless assigned. */
    ownerId: uuid().references(() => users.id, { onDelete: "set null" }),
    name: text().notNull(),
    domain: text(),
    website: text(),
    industry: text(),
    city: text(),
    country: text(),
    ...phoneColumns(),
    customFields: customFields(),
    ...lastContact(),
  },
  (t) => [
    unique("accounts_id_workspace_key").on(t.id, t.workspaceId),
    index("accounts_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    notBlank("accounts_name_not_blank", t.name),
    isoCountry("accounts_country_iso", t.country),
    isoCountry("accounts_phone_country_iso", t.phoneCountry),
    e164("accounts_phone_e164", t.phoneE164),
    index("accounts_workspace_name_idx").on(t.workspaceId, t.name),
    index("accounts_workspace_domain_idx").on(t.workspaceId, t.domain),
    index("accounts_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const lifecycleStage = pgEnum("lifecycle_stage", [
  "lead",
  "prospect",
  "customer",
  "former_customer",
]);
export type LifecycleStage = (typeof lifecycleStage.enumValues)[number];

export const contacts = pgTable(
  "contacts",
  {
    ...recordColumns(),
    /** Who the record belongs to (task 5.1): the creator unless assigned. */
    ownerId: uuid().references(() => users.id, { onDelete: "set null" }),
    firstName: text().notNull().default(""),
    lastName: text().notNull().default(""),
    /** As typed. */
    email: text(),
    /** Lowercased and trimmed: what matching and uniqueness checks use. */
    emailNormalized: text(),
    ...phoneColumns(),
    title: text(),
    accountId: uuid(),
    lifecycleStage: lifecycleStage().notNull().default("lead"),
    /** Set when this contact was merged into another (task 4.9); it's archived then. */
    mergedIntoId: uuid(),
    customFields: customFields(),
    /** IANA timezone for callbacks; the workspace's when null. */
    timezone: text(),
    ...lastContact(),
  },
  (t) => [
    unique("contacts_id_workspace_key").on(t.id, t.workspaceId),
    index("contacts_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    foreignKey({
      name: "contacts_merged_into_fk",
      columns: [t.mergedIntoId, t.workspaceId],
      foreignColumns: [t.id, t.workspaceId],
    }),
    foreignKey({
      name: "contacts_account_fk",
      columns: [t.accountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    check("contacts_has_a_name", sql`btrim(${t.firstName}) <> '' or btrim(${t.lastName}) <> ''`),
    emailShape("contacts_email_shape", t.emailNormalized),
    check(
      "contacts_email_normalized_lower",
      sql`${t.emailNormalized} is null or ${t.emailNormalized} = lower(${t.emailNormalized})`,
    ),
    e164("contacts_phone_e164", t.phoneE164),
    isoCountry("contacts_phone_country_iso", t.phoneCountry),
    index("contacts_workspace_email_idx").on(t.workspaceId, t.emailNormalized),
    index("contacts_workspace_phone_idx").on(t.workspaceId, t.phoneE164),
    index("contacts_workspace_name_idx").on(t.workspaceId, t.lastName, t.firstName),
    index("contacts_workspace_account_idx").on(t.workspaceId, t.accountId),
    index("contacts_workspace_stage_idx").on(t.workspaceId, t.lifecycleStage),
    index("contacts_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

/** Pipelines and their ordered stages. Admins edit them; a deal sits in one stage. */
export const pipelines = pgTable(
  "pipelines",
  {
    ...recordColumns(),
    name: text().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    unique("pipelines_id_workspace_key").on(t.id, t.workspaceId),
    notBlank("pipelines_name_not_blank", t.name),
    index("pipelines_workspace_position_idx").on(t.workspaceId, t.position),
  ],
);

export const stageKind = pgEnum("stage_kind", ["open", "won", "lost"]);

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    ...recordColumns(),
    pipelineId: uuid().notNull(),
    name: text().notNull(),
    position: integer().notNull(),
    kind: stageKind().notNull().default("open"),
    /** Chance of winning, 0-100, for forecasts. */
    probability: integer().notNull().default(0),
  },
  (t) => [
    unique("pipeline_stages_id_pipeline_key").on(t.id, t.pipelineId),
    unique("pipeline_stages_id_workspace_key").on(t.id, t.workspaceId),
    foreignKey({
      name: "pipeline_stages_pipeline_fk",
      columns: [t.pipelineId, t.workspaceId],
      foreignColumns: [pipelines.id, pipelines.workspaceId],
    }).onDelete("cascade"),
    notBlank("pipeline_stages_name_not_blank", t.name),
    check("pipeline_stages_probability_range", sql`${t.probability} between 0 and 100`),
    index("pipeline_stages_pipeline_position_idx").on(t.workspaceId, t.pipelineId, t.position),
  ],
);

export const leadStatus = pgEnum("lead_status", [
  "new",
  "contacted",
  "qualified",
  "unqualified",
  "converted",
]);
export type LeadStatus = (typeof leadStatus.enumValues)[number];

export const deals = pgTable(
  "deals",
  {
    ...recordColumns(),
    /** Who the record belongs to (task 5.1): the creator unless assigned. */
    ownerId: uuid().references(() => users.id, { onDelete: "set null" }),
    name: text().notNull(),
    accountId: uuid(),
    contactId: uuid(),
    pipelineId: uuid().notNull(),
    stageId: uuid().notNull(),
    /** Money as integer minor units (paisa, cents) plus an ISO 4217 currency code. */
    amountMinor: bigint({ mode: "number" }),
    currency: text().notNull().default("PKR"),
    expectedCloseDate: date({ mode: "string" }),
    closedAt: timestamp({ withTimezone: true }),
    customFields: customFields(),
  },
  (t) => [
    unique("deals_id_workspace_key").on(t.id, t.workspaceId),
    index("deals_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    foreignKey({
      name: "deals_account_fk",
      columns: [t.accountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    foreignKey({
      name: "deals_contact_fk",
      columns: [t.contactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }),
    foreignKey({
      name: "deals_pipeline_fk",
      columns: [t.pipelineId, t.workspaceId],
      foreignColumns: [pipelines.id, pipelines.workspaceId],
    }),
    // The stage must belong to the deal's pipeline.
    foreignKey({
      name: "deals_stage_in_pipeline_fk",
      columns: [t.stageId, t.pipelineId],
      foreignColumns: [pipelineStages.id, pipelineStages.pipelineId],
    }),
    notBlank("deals_name_not_blank", t.name),
    check("deals_amount_not_negative", sql`${t.amountMinor} is null or ${t.amountMinor} >= 0`),
    check("deals_currency_iso", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    index("deals_workspace_stage_idx").on(t.workspaceId, t.pipelineId, t.stageId),
    index("deals_workspace_account_idx").on(t.workspaceId, t.accountId),
    index("deals_workspace_contact_idx").on(t.workspaceId, t.contactId),
    index("deals_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const leads = pgTable(
  "leads",
  {
    ...recordColumns(),
    /** Who the record belongs to (task 5.1): the creator unless assigned. */
    ownerId: uuid().references(() => users.id, { onDelete: "set null" }),
    firstName: text().notNull().default(""),
    lastName: text().notNull().default(""),
    companyName: text(),
    title: text(),
    email: text(),
    emailNormalized: text(),
    ...phoneColumns(),
    source: text(),
    status: leadStatus().notNull().default("new"),
    convertedAt: timestamp({ withTimezone: true }),
    convertedContactId: uuid(),
    /** Set when this lead was merged into another (task 4.9); it's archived then. */
    mergedIntoId: uuid(),
    convertedAccountId: uuid(),
    convertedDealId: uuid(),
    customFields: customFields(),
    ...lastContact(),
  },
  (t) => [
    unique("leads_id_workspace_key").on(t.id, t.workspaceId),
    index("leads_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    foreignKey({
      name: "leads_merged_into_fk",
      columns: [t.mergedIntoId, t.workspaceId],
      foreignColumns: [t.id, t.workspaceId],
    }),
    foreignKey({
      name: "leads_converted_contact_fk",
      columns: [t.convertedContactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }),
    foreignKey({
      name: "leads_converted_account_fk",
      columns: [t.convertedAccountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    foreignKey({
      name: "leads_converted_deal_fk",
      columns: [t.convertedDealId, t.workspaceId],
      foreignColumns: [deals.id, deals.workspaceId],
    }),
    check(
      "leads_has_a_name",
      sql`btrim(${t.firstName}) <> '' or btrim(${t.lastName}) <> '' or btrim(coalesce(${t.companyName}, '')) <> ''`,
    ),
    check(
      "leads_converted_consistent",
      sql`(${t.status} = 'converted') = (${t.convertedAt} is not null and ${t.convertedContactId} is not null)`,
    ),
    emailShape("leads_email_shape", t.emailNormalized),
    check(
      "leads_email_normalized_lower",
      sql`${t.emailNormalized} is null or ${t.emailNormalized} = lower(${t.emailNormalized})`,
    ),
    e164("leads_phone_e164", t.phoneE164),
    isoCountry("leads_phone_country_iso", t.phoneCountry),
    index("leads_workspace_status_idx").on(t.workspaceId, t.status),
    index("leads_workspace_email_idx").on(t.workspaceId, t.emailNormalized),
    index("leads_workspace_phone_idx").on(t.workspaceId, t.phoneE164),
    index("leads_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const caseStatusKind = pgEnum("case_status_kind", ["open", "closed"]);

/** Case statuses and priorities are lists admins edit. */
export const caseStatuses = pgTable(
  "case_statuses",
  {
    ...recordColumns(),
    name: text().notNull(),
    position: integer().notNull(),
    kind: caseStatusKind().notNull().default("open"),
  },
  (t) => [
    unique("case_statuses_id_workspace_key").on(t.id, t.workspaceId),
    notBlank("case_statuses_name_not_blank", t.name),
    index("case_statuses_workspace_position_idx").on(t.workspaceId, t.position),
  ],
);

export const casePriorities = pgTable(
  "case_priorities",
  {
    ...recordColumns(),
    name: text().notNull(),
    position: integer().notNull(),
  },
  (t) => [
    unique("case_priorities_id_workspace_key").on(t.id, t.workspaceId),
    notBlank("case_priorities_name_not_blank", t.name),
    index("case_priorities_workspace_position_idx").on(t.workspaceId, t.position),
  ],
);

export const cases = pgTable(
  "cases",
  {
    ...recordColumns(),
    /** Who the record belongs to (task 5.1): the creator unless assigned. */
    ownerId: uuid().references(() => users.id, { onDelete: "set null" }),
    subject: text().notNull(),
    description: text().notNull().default(""),
    contactId: uuid(),
    accountId: uuid(),
    statusId: uuid().notNull(),
    priorityId: uuid().notNull(),
    closedAt: timestamp({ withTimezone: true }),
    customFields: customFields(),
  },
  (t) => [
    unique("cases_id_workspace_key").on(t.id, t.workspaceId),
    index("cases_workspace_owner_idx").on(t.workspaceId, t.ownerId),
    foreignKey({
      name: "cases_contact_fk",
      columns: [t.contactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }),
    foreignKey({
      name: "cases_account_fk",
      columns: [t.accountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    foreignKey({
      name: "cases_status_fk",
      columns: [t.statusId, t.workspaceId],
      foreignColumns: [caseStatuses.id, caseStatuses.workspaceId],
    }),
    foreignKey({
      name: "cases_priority_fk",
      columns: [t.priorityId, t.workspaceId],
      foreignColumns: [casePriorities.id, casePriorities.workspaceId],
    }),
    notBlank("cases_subject_not_blank", t.subject),
    check("cases_is_about_someone", sql`${t.contactId} is not null or ${t.accountId} is not null`),
    index("cases_workspace_status_idx").on(t.workspaceId, t.statusId),
    index("cases_workspace_contact_idx").on(t.workspaceId, t.contactId),
    index("cases_workspace_account_idx").on(t.workspaceId, t.accountId),
    index("cases_workspace_created_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

export const fieldType = pgEnum("field_type", ["text", "number", "date", "picklist", "boolean"]);
export type FieldType = (typeof fieldType.enumValues)[number];

/** Custom fields admins define per record type. Values live in each record's custom_fields. */
export const fieldDefinitions = pgTable(
  "field_definitions",
  {
    ...recordColumns(),
    recordType: recordType().notNull(),
    /** Stable key used in custom_fields, e.g. "budget_band". */
    key: text().notNull(),
    label: text().notNull(),
    type: fieldType().notNull(),
    /** Picklist choices, in order. Empty for other types. */
    options: jsonb().$type<string[]>().notNull().default([]),
    required: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [
    uniqueIndex("field_definitions_key_unique")
      .on(t.workspaceId, t.recordType, t.key)
      .where(sql`archived_at is null`),
    check("field_definitions_key_shape", sql`${t.key} ~ '^[a-z][a-z0-9_]{0,62}$'`),
    notBlank("field_definitions_label_not_blank", t.label),
    check(
      "field_definitions_picklist_has_options",
      sql`${t.type} <> 'picklist' or jsonb_array_length(${t.options}) > 0`,
    ),
    index("field_definitions_workspace_type_idx").on(t.workspaceId, t.recordType, t.position),
  ],
);

export const consentChannel = pgEnum("consent_channel", ["email", "phone", "sms", "whatsapp"]);
export const consentStatus = pgEnum("consent_status", ["granted", "denied", "unknown"]);

/** The current consent per contact and channel. Changes are kept in the audit log. */
export const consents = pgTable(
  "consents",
  {
    ...recordColumns(),
    contactId: uuid().notNull(),
    channel: consentChannel().notNull(),
    status: consentStatus().notNull().default("unknown"),
    /** Where the consent came from, e.g. "web form", "phone call". */
    source: text(),
    recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "consents_contact_fk",
      columns: [t.contactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }).onDelete("cascade"),
    unique("consents_contact_channel_key").on(t.workspaceId, t.contactId, t.channel),
  ],
);

/**
 * A list view someone saved: a name for a list's search, filters, sort and columns. Personal, so
 * each person sees only their own. `query` is the list's URL query string.
 */
export const savedViews = pgTable(
  "saved_views",
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordType: recordType().notNull(),
    name: text().notNull(),
    query: text().notNull().default(""),
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
  },
  (t) => [
    notBlank("saved_views_name_not_blank", t.name),
    check("saved_views_name_length", sql`char_length(${t.name}) <= 80`),
    check("saved_views_query_length", sql`char_length(${t.query}) <= 2000`),
    uniqueIndex("saved_views_name_unique").on(
      t.workspaceId,
      t.userId,
      t.recordType,
      sql`lower(${t.name})`,
    ),
  ],
);

// --- Stage 3: timeline, attachments, transcripts, tasks, outbox -------------------------------

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const interactionType = pgEnum("interaction_type", [
  "call",
  "email",
  "whatsapp",
  "meeting",
  "note",
]);
export type InteractionType = (typeof interactionType.enumValues)[number];
export const interactionDirection = pgEnum("interaction_direction", ["inbound", "outbound"]);
export const callOutcome = pgEnum("call_outcome", [
  "connected",
  "no_answer",
  "busy",
  "voicemail",
  "wrong_number",
]);

/** Links from a timeline entry, task or similar to the records it's about. */
const recordLinks = () => ({
  contactId: uuid(),
  accountId: uuid(),
  leadId: uuid(),
  dealId: uuid(),
  caseId: uuid(),
});

/**
 * The timeline: calls, emails, WhatsApp messages, meetings and notes. Append-only (a trigger and
 * the app role's grants refuse updates and deletes; corrections are new entries). Partitioned by
 * month on occurred_at (see migrations/0008), so the primary key includes occurred_at.
 */
export const interactions = pgTable(
  "interactions",
  {
    id: uuid()
      .notNull()
      .$defaultFn(() => newId()),
    workspaceId: workspaceId(),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    type: interactionType().notNull(),
    direction: interactionDirection(),
    subject: text(),
    body: text().notNull().default(""),
    callOutcome: callOutcome(),
    durationSeconds: integer(),
    ...recordLinks(),
    ...timestamps,
    ...authorship,
    searchVector: tsvector().generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce(subject, '') || ' ' || body)`,
    ),
  },
  (t) => [
    primaryKey({ columns: [t.id, t.occurredAt] }),
    foreignKey({
      name: "interactions_contact_fk",
      columns: [t.contactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }),
    foreignKey({
      name: "interactions_account_fk",
      columns: [t.accountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    foreignKey({
      name: "interactions_lead_fk",
      columns: [t.leadId, t.workspaceId],
      foreignColumns: [leads.id, leads.workspaceId],
    }),
    foreignKey({
      name: "interactions_deal_fk",
      columns: [t.dealId, t.workspaceId],
      foreignColumns: [deals.id, deals.workspaceId],
    }),
    foreignKey({
      name: "interactions_case_fk",
      columns: [t.caseId, t.workspaceId],
      foreignColumns: [cases.id, cases.workspaceId],
    }),
    check(
      "interactions_is_about_something",
      sql`num_nonnulls(${t.contactId}, ${t.accountId}, ${t.leadId}, ${t.dealId}, ${t.caseId}) > 0`,
    ),
    check(
      "interactions_call_fields_only_on_calls",
      sql`${t.type} = 'call' or (${t.callOutcome} is null)`,
    ),
    check(
      "interactions_duration_range",
      sql`${t.durationSeconds} is null or ${t.durationSeconds} between 0 and 86400`,
    ),
    check("interactions_body_length", sql`char_length(${t.body}) <= 100000`),
    index("interactions_contact_idx").on(t.workspaceId, t.contactId, t.occurredAt.desc()),
    index("interactions_account_idx").on(t.workspaceId, t.accountId, t.occurredAt.desc()),
    index("interactions_lead_idx").on(t.workspaceId, t.leadId, t.occurredAt.desc()),
    index("interactions_deal_idx").on(t.workspaceId, t.dealId, t.occurredAt.desc()),
    index("interactions_case_idx").on(t.workspaceId, t.caseId, t.occurredAt.desc()),
    index("interactions_search_idx").using("gin", t.searchVector),
  ],
);

/** A file on a timeline entry, kept in the private "attachments" storage bucket. */
export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    workspaceId: workspaceId(),
    interactionId: uuid().notNull(),
    interactionOccurredAt: timestamp({ withTimezone: true }).notNull(),
    fileName: text().notNull(),
    /** The type read from the file's content, not the name or the browser's claim. */
    contentType: text().notNull(),
    sizeBytes: integer().notNull(),
    /** Object path in the bucket: <workspace>/<attachment id>. */
    storagePath: text().notNull(),
    ...timestamps,
    ...authorship,
  },
  (t) => [
    foreignKey({
      name: "attachments_interaction_fk",
      columns: [t.interactionId, t.interactionOccurredAt],
      foreignColumns: [interactions.id, interactions.occurredAt],
    }).onDelete("cascade"),
    unique("attachments_storage_path_key").on(t.storagePath),
    notBlank("attachments_file_name_not_blank", t.fileName),
    check("attachments_size_range", sql`${t.sizeBytes} between 1 and 26214400`),
    index("attachments_interaction_idx").on(t.workspaceId, t.interactionId),
  ],
);

export const transcriptFormat = pgEnum("transcript_format", ["txt", "docx", "vtt", "srt"]);

/** The text of a call, uploaded as a file and stored as plain text. One per call. */
export const transcripts = pgTable(
  "transcripts",
  {
    id: id(),
    workspaceId: workspaceId(),
    interactionId: uuid().notNull(),
    interactionOccurredAt: timestamp({ withTimezone: true }).notNull(),
    sourceFileName: text().notNull(),
    format: transcriptFormat().notNull(),
    text: text().notNull(),
    ...timestamps,
    ...authorship,
    searchVector: tsvector().generatedAlwaysAs(sql`to_tsvector('simple', text)`),
  },
  (t) => [
    foreignKey({
      name: "transcripts_interaction_fk",
      columns: [t.interactionId, t.interactionOccurredAt],
      foreignColumns: [interactions.id, interactions.occurredAt],
    }).onDelete("cascade"),
    unique("transcripts_interaction_key").on(t.interactionId),
    check("transcripts_text_length", sql`char_length(${t.text}) <= 2000000`),
    index("transcripts_workspace_idx").on(t.workspaceId),
    index("transcripts_search_idx").using("gin", t.searchVector),
  ],
);

export const taskKind = pgEnum("task_kind", ["task", "callback"]);
export const taskStatus = pgEnum("task_status", ["open", "done", "cancelled"]);

/**
 * To-dos and callbacks. A callback is a slot (due_at to ends_at) with a person; two open
 * callbacks with the same contact can't overlap (exclusion constraint in migrations/0008).
 */
export const tasks = pgTable(
  "tasks",
  {
    ...recordColumns(),
    kind: taskKind().notNull().default("task"),
    title: text().notNull(),
    notes: text().notNull().default(""),
    dueAt: timestamp({ withTimezone: true }).notNull(),
    /** End of a callback's slot; null for tasks. */
    endsAt: timestamp({ withTimezone: true }),
    /** IANA timezone the due time was chosen in (the contact's, else the workspace's). */
    timezone: text().notNull(),
    status: taskStatus().notNull().default("open"),
    completedAt: timestamp({ withTimezone: true }),
    assignedTo: uuid().references(() => users.id, { onDelete: "set null" }),
    ...recordLinks(),
  },
  (t) => [
    unique("tasks_id_workspace_key").on(t.id, t.workspaceId),
    foreignKey({
      name: "tasks_contact_fk",
      columns: [t.contactId, t.workspaceId],
      foreignColumns: [contacts.id, contacts.workspaceId],
    }),
    foreignKey({
      name: "tasks_account_fk",
      columns: [t.accountId, t.workspaceId],
      foreignColumns: [accounts.id, accounts.workspaceId],
    }),
    foreignKey({
      name: "tasks_lead_fk",
      columns: [t.leadId, t.workspaceId],
      foreignColumns: [leads.id, leads.workspaceId],
    }),
    foreignKey({
      name: "tasks_deal_fk",
      columns: [t.dealId, t.workspaceId],
      foreignColumns: [deals.id, deals.workspaceId],
    }),
    foreignKey({
      name: "tasks_case_fk",
      columns: [t.caseId, t.workspaceId],
      foreignColumns: [cases.id, cases.workspaceId],
    }),
    notBlank("tasks_title_not_blank", t.title),
    check("tasks_callback_has_a_slot", sql`(${t.kind} = 'callback') = (${t.endsAt} is not null)`),
    check("tasks_slot_order", sql`${t.endsAt} is null or ${t.endsAt} > ${t.dueAt}`),
    check(
      "tasks_callback_with_someone",
      sql`${t.kind} <> 'callback' or ${t.contactId} is not null`,
    ),
    check("tasks_done_consistent", sql`(${t.status} = 'done') = (${t.completedAt} is not null)`),
    index("tasks_assignee_due_idx").on(t.workspaceId, t.assignedTo, t.status, t.dueAt),
    index("tasks_contact_idx").on(t.workspaceId, t.contactId, t.dueAt),
    index("tasks_due_idx").on(t.workspaceId, t.status, t.dueAt),
  ],
);

/**
 * Events written in the same transaction as the change they describe (the transactional outbox).
 * A relay publishes them later; Phase 1 only writes them.
 */
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: id(),
    workspaceId: workspaceId(),
    /** e.g. "interaction.logged". */
    topic: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
    ...authorship,
    processedAt: timestamp({ withTimezone: true }),
    attempts: integer().notNull().default(0),
    lastError: text(),
  },
  (t) => [
    notBlank("outbox_events_topic_not_blank", t.topic),
    index("outbox_events_pending_idx")
      .on(t.createdAt)
      .where(sql`processed_at is null`),
  ],
);

/**
 * The records a person opened, for "Recently viewed" on the dashboard: one row per person and
 * record, with the last time they opened it. Personal, like saved views.
 */
export const recordViews = pgTable(
  "record_views",
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordType: recordType().notNull(),
    /** Not a foreign key: it points at one of five tables. Reads join and skip archived rows. */
    recordId: uuid().notNull(),
    viewedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
    ...authorship,
  },
  (t) => [
    uniqueIndex("record_views_person_record_unique").on(
      t.workspaceId,
      t.userId,
      t.recordType,
      t.recordId,
    ),
    index("record_views_recent_idx").on(t.workspaceId, t.userId, t.viewedAt.desc()),
  ],
);

// --- Stage 4: import and export --------------------------------------------------------------

export const importSource = pgEnum("import_source", ["file", "google_sheet"]);
export const importFileType = pgEnum("import_file_type", ["csv", "xlsx"]);
export const importTarget = pgEnum("import_target", ["lead", "contact"]);
/**
 * uploaded → (mapped and checked) ready → queued → running → done | failed; a done import can be
 * undone (undoing → undone).
 */
export const importStatus = pgEnum("import_status", [
  "uploaded",
  "ready",
  "queued",
  "running",
  "done",
  "failed",
  "undoing",
  "undone",
]);
export const importRowAction = pgEnum("import_row_action", ["new", "update", "skip", "error"]);

export interface ImportCounts {
  new: number;
  update: number;
  skip: number;
  error: number;
}

/** One uploaded sheet (or Google Sheet) on its way into the workspace. */
export const imports = pgTable(
  "imports",
  {
    id: id(),
    workspaceId: workspaceId(),
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
    source: importSource().notNull(),
    fileName: text().notNull(),
    fileType: importFileType().notNull(),
    sizeBytes: integer().notNull(),
    /** In the private `imports` bucket. */
    storagePath: text().notNull(),
    /** The share link, for a Google Sheet. */
    sourceUrl: text(),
    /** The workbook's tabs, in order; empty for CSV. */
    tabs: jsonb().$type<string[]>().notNull().default([]),
    /** The tab being imported (an .xlsx); null for CSV. */
    tab: text(),
    headers: jsonb().$type<string[]>().notNull().default([]),
    headerRow: integer().notNull().default(0),
    totalRows: integer().notNull().default(0),
    /** The first few rows' cells, so the mapping step can show examples without reading the file. */
    sample: jsonb().$type<string[][]>().notNull().default([]),
    target: importTarget(),
    /** Column header → field key, chosen in the mapping step. */
    mapping: jsonb().$type<Record<string, string>>().notNull().default({}),
    /**
     * Who new records belong to (task 5.1): the person importing, one chosen person, or shared
     * out in turn (round-robin) between several.
     */
    assignment: jsonb()
      .$type<{ mode: "me" | "person" | "round_robin"; userIds: string[] }>()
      .notNull()
      .default({ mode: "me", userIds: [] }),
    status: importStatus().notNull().default("uploaded"),
    processedRows: integer().notNull().default(0),
    counts: jsonb()
      .$type<ImportCounts>()
      .notNull()
      .default({ new: 0, update: 0, skip: 0, error: 0 }),
    /** Why it failed, in words for people. */
    failure: text(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("imports_id_workspace_key").on(t.id, t.workspaceId),
    notBlank("imports_file_name_not_blank", t.fileName),
    check("imports_size_positive", sql`${t.sizeBytes} > 0`),
    check("imports_rows_counted", sql`${t.processedRows} between 0 and ${t.totalRows}`),
    index("imports_recent_idx").on(t.workspaceId, t.createdAt.desc()),
  ],
);

/** One row of an import: what the sheet said, what will happen to it, and what it changed. */
export const importRows = pgTable(
  "import_rows",
  {
    id: id(),
    workspaceId: workspaceId(),
    importId: uuid().notNull(),
    ...timestamps,
    ...authorship,
    /** Where it was in the sheet, for messages ("row 12"). */
    rowNumber: integer().notNull(),
    cells: jsonb().$type<string[]>().notNull(),
    /** Decided when the rows are checked against what's already there. */
    action: importRowAction(),
    /** The row's values after mapping and cleaning (field key → value). */
    values: jsonb().$type<Record<string, unknown>>(),
    errors: jsonb().$type<{ field: string; message: string }[]>().notNull().default([]),
    /** Why a row is skipped or what an update changes, in words for people (task 4.6). */
    note: text(),
    /** The record created or updated (or matched, for a skip). */
    recordType: recordType(),
    recordId: uuid(),
    /** For an update: the fields it changed, as they were before, so the import can be undone. */
    previousValues: jsonb().$type<Record<string, unknown>>(),
    /**
     * For an update: the same fields as the import set them (task 4.8). Undo puts a field back only
     * while it still holds this, so later edits are kept.
     */
    appliedValues: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [
    foreignKey({
      name: "import_rows_import_fk",
      columns: [t.importId, t.workspaceId],
      foreignColumns: [imports.id, imports.workspaceId],
    }).onDelete("cascade"),
    uniqueIndex("import_rows_row_unique").on(t.importId, t.rowNumber),
    index("import_rows_action_idx").on(t.importId, t.action),
  ],
);

/**
 * How a sheet's columns map to fields, remembered per set of headers so the next sheet with the
 * same columns is mapped the same way (task 4.5).
 */
export const importMappings = pgTable(
  "import_mappings",
  {
    id: id(),
    workspaceId: workspaceId(),
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
    /** The headers, tidied and in order: what identifies "the same sheet". */
    headersKey: text().notNull(),
    headers: jsonb().$type<string[]>().notNull(),
    target: importTarget().notNull(),
    /** Column header → field key. */
    mapping: jsonb().$type<Record<string, string>>().notNull(),
  },
  (t) => [unique("import_mappings_headers_key").on(t.workspaceId, t.headersKey)],
);

// --- Stage 5: team mode ----------------------------------------------------------------------

/**
 * Who is calling which lead (task 5.6). One row per lead: "Next lead" claims a lead nobody holds,
 * or one whose claim ran out (`expires_at`), so two people never call the same lead. Activity on
 * the lead moves `expires_at` on. A released claim is deleted: it's working state, not history.
 */
export const callClaims = pgTable(
  "call_claims",
  {
    id: id(),
    workspaceId: workspaceId(),
    leadId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    claimedAt: timestamp({ withTimezone: true }).notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ...timestamps,
    ...authorship,
  },
  (t) => [
    uniqueIndex("call_claims_lead_unique").on(t.leadId),
    index("call_claims_person_idx").on(t.workspaceId, t.userId),
    foreignKey({
      name: "call_claims_lead_fk",
      columns: [t.leadId, t.workspaceId],
      foreignColumns: [leads.id, leads.workspaceId],
    }).onDelete("cascade"),
    check("call_claims_expires_after_claim", sql`${t.expiresAt} > ${t.claimedAt}`),
  ],
);
