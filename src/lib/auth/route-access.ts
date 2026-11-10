/** What the proxy does with a request, before any page or API code runs. */
export type RouteAccess = "allow" | "login" | "unauthorized" | "not-found";

const PUBLIC_PATHS = ["/login", "/auth/", "/api/health"];
const DEV_TOOLS_PATHS = ["/dev", "/api/dev"];

const matches = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(base.endsWith("/") ? base : `${base}/`);

/** The dev tools panel and its API. They don't exist in production. */
export function isDevToolsPath(pathname: string): boolean {
  return DEV_TOOLS_PATHS.some((base) => matches(pathname, base));
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((base) => matches(pathname, base));
}

/**
 * The first gate on every request:
 * - dev tools paths answer 404 unless dev tools are enabled, signed in or not;
 * - everything except the public paths needs a session: pages go to the login page,
 *   API routes answer 401.
 * Role checks happen after this, in the page, action or API route itself.
 */
export function routeAccess(
  pathname: string,
  context: { signedIn: boolean; devTools: boolean },
): RouteAccess {
  if (isDevToolsPath(pathname) && !context.devTools) return "not-found";
  if (context.signedIn || isPublicPath(pathname)) return "allow";
  return pathname.startsWith("/api/") ? "unauthorized" : "login";
}
