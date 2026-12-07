import type { MembershipRole } from "@leadline/db";
import { ForbiddenError } from "../errors.ts";

/** Everything a person can be allowed to do. Later stages add record actions here. */
export const ACTIONS = [
  "workspace.read",
  "members.read",
  "members.invite",
  "members.change_role",
  "invitations.read",
  "invitations.revoke",
  "audit.read",
  "records.read",
  "records.create",
  "records.update",
  "records.archive",
  "views.manage",
  "fields.manage",
  "settings.manage",
  "activities.log",
  "tasks.manage",
  "imports.manage",
  "records.export",
  "records.merge",
  "records.assign",
  "leads.call",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Which role may do what. The only place this is decided; RLS policies mirror it. */
const GRANTS: Record<MembershipRole, ReadonlySet<Action>> = {
  admin: new Set(ACTIONS),
  manager: new Set([
    "workspace.read",
    "members.read",
    "audit.read",
    "records.read",
    "records.create",
    "records.update",
    "records.archive",
    "views.manage",
    "activities.log",
    "tasks.manage",
    "imports.manage",
    "records.export",
    "records.merge",
    "records.assign",
    "leads.call",
  ]),
  member: new Set([
    "workspace.read",
    "members.read",
    "records.read",
    "records.create",
    "records.update",
    "views.manage",
    "activities.log",
    "tasks.manage",
    "leads.call",
  ]),
};

export function can(role: MembershipRole, action: Action): boolean {
  return GRANTS[role].has(action);
}

/** Throws ForbiddenError unless `actor`'s role allows `action`. */
export function assertCan(actor: { role: MembershipRole }, action: Action): void {
  if (!can(actor.role, action)) throw new ForbiddenError("You don't have permission to do that.");
}
