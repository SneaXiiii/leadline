import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { upsertUser } from "@/lib/auth/users";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Where Google and Microsoft send the visitor back to after they approve the sign-in. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const failed = new URL("/login?error=callback", request.url);
  if (!code) return NextResponse.redirect(failed);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user?.email) return NextResponse.redirect(failed);

  const metadata = data.user.user_metadata as { full_name?: string; name?: string };
  await upsertUser(getDb(), {
    id: data.user.id,
    email: data.user.email,
    name: metadata.full_name ?? metadata.name,
  });
  return NextResponse.redirect(new URL("/", request.url));
}
