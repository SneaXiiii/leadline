"use server";

import { ForbiddenError, NotFoundError } from "@leadline/core";
import { schema } from "@leadline/db";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/lib/db.ts";
import { devLoginEnabled } from "@/lib/dev-login.ts";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server.ts";

/** Signs in as any user in the local database, without their password. Development and demos. */
export async function devSignIn(userId: unknown): Promise<void> {
  if (!devLoginEnabled()) throw new ForbiddenError("Dev login is turned off.");
  const id = z.uuid().parse(userId);

  const [user] = await getDb()
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, id));
  if (!user) throw new NotFoundError("That user doesn't exist.");

  // A one-time sign-in token from the admin API, redeemed at once for a session cookie.
  const { data, error } = await createSupabaseAdminClient().auth.admin.generateLink({
    type: "magiclink",
    email: user.email,
  });
  if (error) throw error;
  const supabase = await createSupabaseServerClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: data.properties.hashed_token,
  });
  if (verifyError) throw verifyError;
  redirect("/");
}
