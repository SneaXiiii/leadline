import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { routeAccess } from "@/lib/auth/route-access";
import { devToolsEnabled } from "@/lib/env";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/server";

/**
 * Runs before every request: keeps the Supabase session cookies fresh, and turns away
 * visitors who aren't signed in. This is a first check only; pages and API routes still
 * check the user (and role) themselves. The rules are in `routeAccess`.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  const access = routeAccess(request.nextUrl.pathname, {
    signedIn: !!data?.claims,
    devTools: devToolsEnabled(),
  });
  switch (access) {
    case "allow":
      return response;
    case "not-found":
      return new NextResponse("Not found", { status: 404 });
    case "unauthorized":
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    case "login":
      return NextResponse.redirect(new URL("/login", request.url));
  }
}

export const config = {
  // Everything except Next.js internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
