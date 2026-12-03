import { sql } from "drizzle-orm";
import {
  check,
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
    ...timestamps,
    ...authorship,
    version: integer().notNull().default(1),
  },
  (t) => [check("workspaces_name_not_blank", sql`btrim(${t.name}) <> ''`)],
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
