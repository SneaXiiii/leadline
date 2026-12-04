import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-redirect.ts";
import { createSupabaseServerClient } from "@/lib/supabase/server.ts";

const LINK_TYPES: readonly EmailOtpType[] = ["invite", "magiclink", "recovery", "email"];

/** Where email links land (see supabase/templates): verifies the token and starts a session. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = LINK_TYPES.find((t) => t === params.get("type"));

  if (tokenHash && type) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) redirect(safeNextPath(params.get("next")));
  }
  redirect("/sign-in?error=link");
}
