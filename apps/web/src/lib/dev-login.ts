import "server-only";
import { devLoginOn } from "./dev-login-rule.ts";
import { env } from "./env.ts";

/**
 * One-click sign-in: in development when DEMO_LOGIN=true, and in the production build that
 * `pnpm demo` serves (see dev-login-rule.ts). The "Demo data" banner shows whenever it's on.
 */
export function devLoginEnabled(): boolean {
  return devLoginOn({ nodeEnv: process.env.NODE_ENV, ...env() });
}
