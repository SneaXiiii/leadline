import { ForbiddenError } from "../errors.ts";
import type { Member } from "../workspaces/membership.ts";

/** Admin-only actions call this first. (Task 1.6 replaces it with the permission service.) */
export function requireAdmin(actor: Member): void {
  if (actor.role !== "admin") throw new ForbiddenError("Only admins can manage the team.");
}
