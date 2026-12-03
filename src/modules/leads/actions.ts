"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { getProviders } from "@/providers";
import { dismissDuplicateGroup, mergeLeads } from "./duplicates";
import { deleteView, saveView, type SavedView } from "./list";

export type FormState = { error?: string; message?: string };

// Every action starts from the signed-in user; the service functions check their role.

export async function saveViewAction(input: {
  name: string;
  config: unknown;
}): Promise<{ view: SavedView } | { error: string }> {
  const user = await requireUser();
  try {
    const view = await saveView(getDb(), user, { name: String(input.name), config: input.config });
    return { view };
  } catch (err) {
    return { error: userMessage(err) };
  }
}

export async function deleteViewAction(viewId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteView(getDb(), user, String(viewId));
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}

/** Merges the other leads of a duplicate group into the one picked to keep. */
export async function mergeLeadsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const keepId = String(formData.get("keepId") ?? "");
    if (!keepId) return { error: "Pick the lead to keep." };
    const mergeIds = formData.getAll("leadId").map(String);
    await mergeLeads(getDb(), user, { keepId, mergeIds }, getProviders().clock.now());
    refresh();
    return { message: "Merged." };
  } catch (err) {
    return { error: userMessage(err) };
  }
}

export async function dismissDuplicateAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await dismissDuplicateGroup(getDb(), user, {
      field: String(formData.get("field")),
      value: String(formData.get("value")),
    });
    refresh();
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}
