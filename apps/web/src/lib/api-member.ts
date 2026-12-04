import "server-only";
import { can, findMember, type Action, type Member } from "@leadline/core";
import { getDb } from "./db.ts";
import { getUserId } from "./session.ts";

/**
 * The signed-in member for a route handler, if they may do `action`; otherwise the response to
 * send (401 signed out, 403 no workspace or not allowed). Mirrors the tRPC middleware.
 */
export async function memberFor(action: Action): Promise<Member | Response> {
  const userId = await getUserId();
  if (!userId)
    return Response.json({ code: "UNAUTHORIZED", message: "Sign in first." }, { status: 401 });
  const member = await findMember(getDb(), userId);
  if (!member) {
    return Response.json(
      { code: "FORBIDDEN", message: "You're not in a workspace yet." },
      { status: 403 },
    );
  }
  if (!can(member.role, action)) {
    return Response.json(
      { code: "FORBIDDEN", message: "You don't have permission to do that." },
      { status: 403 },
    );
  }
  return member;
}

/** Refuses a state-changing request from another site (the Origin header must be ours). */
export function crossSite(request: Request): Response | null {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json(
      { code: "FORBIDDEN", message: "Cross-site request refused." },
      { status: 403 },
    );
  }
  return null;
}
