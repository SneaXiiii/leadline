import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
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

export const accounts = pgTable(
  "accounts",
  {
    ...recordColumns(),
    name: text().notNull(),
    domain: text(),
    website: text(),
    industry: text(),
    city: text(),
    country: text(),
    ...phoneColumns(),
    customFields: customFields(),
  },
  (t) => [
    unique("accounts_id_workspace_key").on(t.id, t.workspaceId),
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
    customFields: customFields(),
  },
  (t) => [
    unique("contacts_id_workspace_key").on(t.id, t.workspaceId),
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
    convertedAccountId: uuid(),
    convertedDealId: uuid(),
    customFields: customFields(),
  },
  (t) => [
    unique("leads_id_workspace_key").on(t.id, t.workspaceId),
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
