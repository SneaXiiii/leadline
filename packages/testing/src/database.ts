/** Integration tests get their own database on the local server, so they never touch dev data. */
export const TEST_DATABASE_NAME = "leadline_test";

/** The local Postgres server, from DATABASE_URL in the root .env.local. */
export function serverDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Run `pnpm db:start` then `pnpm env:local` first.");
  }
  return url;
}

export function testDatabaseUrl(): string {
  const url = new URL(serverDatabaseUrl());
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.href;
}
