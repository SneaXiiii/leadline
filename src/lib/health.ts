import postgres from "postgres";

export type CheckResult = { ok: true } | { ok: false; error: string };

export async function checkDatabase(databaseUrl: string | undefined): Promise<CheckResult> {
  if (!databaseUrl) return { ok: false, error: "DATABASE_URL is not set" };
  const sql = postgres(databaseUrl, { max: 1, connect_timeout: 3 });
  try {
    await sql`select 1`;
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  } finally {
    await sql.end({ timeout: 1 });
  }
}

export async function checkAuth(
  supabaseUrl: string | undefined,
  publishableKey: string | undefined,
): Promise<CheckResult> {
  if (!supabaseUrl || !publishableKey) {
    return {
      ok: false,
      error: "NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set",
    };
  }
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, {
      headers: { apikey: publishableKey },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? { ok: true } : { ok: false, error: `Auth answered ${res.status}` };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message || err.name : String(err);
}
