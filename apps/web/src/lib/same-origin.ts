/**
 * The host the browser asked for. Behind a proxy or tunnel (task 6.3) the request reaching the
 * app may be plain http to localhost; the proxy passes the browser's host on in Host or
 * X-Forwarded-Host.
 */
function browserHost(request: Request): string {
  return (
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    new URL(request.url).host
  );
}

/** The site's address as the browser sees it, for links the app sends out (e.g. invitations). */
export function siteOrigin(request: Request): string {
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const scheme =
    proto === "https" || proto === "http" ? `${proto}:` : new URL(request.url).protocol;
  return `${scheme}//${browserHost(request)}`;
}

/**
 * True if `request` came from a page of this app: its Origin (sent by browsers on every
 * state-changing request) names the host the browser asked for. Hosts are compared without the
 * scheme, as Next.js does for server actions, because a tunnel ends https before the app.
 */
export function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === browserHost(request);
  } catch {
    return false;
  }
}
