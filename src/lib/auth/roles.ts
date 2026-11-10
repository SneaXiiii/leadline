import { ForbiddenError } from "@/lib/errors";
import type { AppUser, Role } from "./users";

/** Higher ranks can do everything lower ranks can. */
const RANK: Record<Role, number> = { rep: 1, manager: 2, admin: 3 };

export const ROLE_LABELS: Record<Role, string> = { admin: "Admin", manager: "Manager", rep: "Rep" };

export type Member = AppUser & { membership: NonNullable<AppUser["membership"]> };

/** True when the user is in a workspace with at least the given role. */
export function hasRole(user: AppUser | null, minimum: Role): user is Member {
  return !!user?.membership && RANK[user.membership.role] >= RANK[minimum];
}

/**
 * The check every protected page, action and API route starts with. Returns the user,
 * now known to be in a workspace, or throws ForbiddenError.
 */
export function requireRole(user: AppUser | null, minimum: Role): Member {
  if (!hasRole(user, minimum)) {
    throw new ForbiddenError(
      user?.membership
        ? `Only ${minimum === "rep" ? "team members" : `${minimum}s`} can do this.`
        : "You need to be in a workspace to do this.",
    );
  }
  return user;
}
