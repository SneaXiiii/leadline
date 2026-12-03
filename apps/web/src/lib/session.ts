import "server-only";
import { findMember, type Member } from "@leadline/core";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "./db.ts";
import { createSupabaseServerClient } from "./supabase/server.ts";

/** The signed-in user's id, or null. Verifies the session token; shared within one request. */
export const getUserId = cache(async (): Promise<string | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
});

/** The signed-in user's id; sends visitors who aren't signed in to the sign-in page. */
export async function requireUserId(): Promise<string> {
  const userId = await getUserId();
  if (!userId) redirect("/sign-in");
  return userId;
}

/** The signed-in member and their workspace. Signed-in people with no workspace go to /welcome. */
export const requireMember = cache(async (): Promise<Member> => {
  const userId = await requireUserId();
  const member = await findMember(getDb(), userId);
  if (!member) redirect("/welcome");
  return member;
});
