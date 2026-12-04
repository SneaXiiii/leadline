"use server";

import { setUpFirstWorkspace } from "@leadline/core";
import { setupInput } from "@leadline/core/schemas";
import { redirect } from "next/navigation";
import { actionError, type ActionResult } from "@/lib/action-result.ts";
import { supabaseAuthAdmin } from "@/lib/auth-admin.ts";
import { getDb } from "@/lib/db.ts";
import { createSupabaseServerClient } from "@/lib/supabase/server.ts";

/** Creates the first workspace and admin, signs the admin in, and opens the dashboard. */
export async function setUp(values: unknown): Promise<ActionResult> {
  try {
    const data = setupInput.parse(values);
    await setUpFirstWorkspace(getDb(), supabaseAuthAdmin(), data);
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });
    if (error) throw error;
  } catch (error) {
    return actionError(error);
  }
  redirect("/");
}
