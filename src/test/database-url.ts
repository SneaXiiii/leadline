/** Integration tests get their own database on the local server, so they never touch dev data. */
export const TEST_DATABASE_NAME = "leadline_test";

export function adminDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Run `npm run env:local` first.");
  return url;
}

export function testDatabaseUrl(): string {
  const url = new URL(adminDatabaseUrl());
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.href;
}
