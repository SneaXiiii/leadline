/**
 * The local Supabase database, from DATABASE_URL in the root .env.local. Integration tests run
 * here (Supabase's auth schema and roles only exist in this database), each inside a transaction
 * that is rolled back, so they never change dev data.
 */
export function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Run `pnpm db:start` then `pnpm env:local` first.");
  }
  return url;
}
