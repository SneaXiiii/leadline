import "server-only";
import { env } from "./env.ts";

/** One-click sign-in exists only outside production builds, and only when DEMO_LOGIN=true. */
export function devLoginEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && env().DEMO_LOGIN;
}
