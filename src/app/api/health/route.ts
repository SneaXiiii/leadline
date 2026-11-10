import { connection } from "next/server";
import { checkAuth, checkDatabase } from "@/lib/health";

/** Reports whether the app can reach Postgres and Supabase Auth. 503 if either is down. */
export async function GET() {
  await connection();
  const [database, auth] = await Promise.all([
    checkDatabase(process.env.DATABASE_URL),
    checkAuth(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
  ]);
  const ok = database.ok && auth.ok;
  return Response.json({ ok, database, auth }, { status: ok ? 200 : 503 });
}
