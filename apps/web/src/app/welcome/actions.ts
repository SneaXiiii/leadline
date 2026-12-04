"use server";

import { acceptInvitation } from "@leadline/core";
import { acceptInvitationInput } from "@leadline/core/schemas";
import { redirect } from "next/navigation";
import { actionError, type ActionResult } from "@/lib/action-result.ts";
import { getDb } from "@/lib/db.ts";
import { requireUserId } from "@/lib/session.ts";
import { createSupabaseServerClient } from "@/lib/supabase/server.ts";
import { needsPassword } from "./needs-password.ts";

/** Joins the invited workspace; people new to Leadline set their password at the same time. */
export async function acceptInvitationAction(values: unknown): Promise<ActionResult> {
  try {
    const userId = await requireUserId();
    const input = acceptInvitationInput.parse(values);
    if (await needsPassword()) {
      if (!input.password) {
        return { ok: false, error: "Choose a password so you can sign in next time." };
      }
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.auth.updateUser({
        password: input.password,
        data: { full_name: input.fullName, password_set: true },
      });
      if (error) throw error;
    }
    await acceptInvitation(getDb(), userId, input);
  } catch (error) {
    return actionError(error);
  }
  redirect("/");
}
