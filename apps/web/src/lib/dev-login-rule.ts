// When one-click sign-in (and the "Demo data" banner) is on. Kept apart from dev-login.ts so a
// unit test can check it without a server environment.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export interface DevLoginSettings {
  nodeEnv: string | undefined;
  DEMO_LOGIN: boolean;
  LEADLINE_DEMO: boolean;
  DATABASE_URL: string;
}

/**
 * On when DEMO_LOGIN=true and either this is a development server, or `pnpm demo` is serving a
 * production build (LEADLINE_DEMO=true) from a database on this machine. Anywhere else, a
 * production build never offers it, whatever the env file says.
 */
export function devLoginOn(settings: DevLoginSettings): boolean {
  if (!settings.DEMO_LOGIN) return false;
  if (settings.nodeEnv !== "production") return true;
  return settings.LEADLINE_DEMO && LOCAL_HOSTS.has(new URL(settings.DATABASE_URL).hostname);
}
