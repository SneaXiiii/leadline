/** Only same-site paths are allowed as a post-sign-in destination (no open redirects). */
export function safeNextPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  if (value.startsWith("/\\")) return fallback;
  return value;
}
