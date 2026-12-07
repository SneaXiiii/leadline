// Drizzle schema, migrations, RLS policies and seed. The only package that talks to Postgres.
export { connect, type Database, type Db, type Transaction } from "./client.ts";
export { notArchived } from "./archive.ts";
export {
  createWorkspaceDefaults,
  DEFAULT_CASE_PRIORITIES,
  DEFAULT_CASE_STATUSES,
  DEFAULT_PIPELINE,
} from "./defaults.ts";
export { newId } from "./ids.ts";
export { withUser } from "./rls.ts";
export * as schema from "./schema.ts";
export type { LeadStatus, MembershipRole } from "./schema.ts";
