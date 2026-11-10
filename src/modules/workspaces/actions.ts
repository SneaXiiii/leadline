"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { getProviders } from "@/providers";
import { acceptInvite, createWorkspace, inviteMember, removeMember, revokeInvite } from "./service";

/** What a form shows after it is submitted. */
export type FormState = { error?: string; message?: string };

// Every action starts from the signed-in user; the service functions check their role.

export async function createWorkspaceAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await createWorkspace(getDb(), user, String(formData.get("name") ?? ""));
  } catch (err) {
    return { error: userMessage(err) };
  }
  redirect("/");
}

export async function acceptInviteAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const now = getProviders().clock.now();
    await acceptInvite(getDb(), user, String(formData.get("inviteId")), now);
  } catch (err) {
    return { error: userMessage(err) };
  }
  redirect("/");
}

export async function inviteMemberAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const invite = await inviteMember(getDb(), user, {
      email: String(formData.get("email") ?? ""),
      role: String(formData.get("role") ?? ""),
    });
    refresh();
    return { message: `Invited ${invite.email}.` };
  } catch (err) {
    return { error: userMessage(err) };
  }
}

export async function revokeInviteAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await revokeInvite(getDb(), user, String(formData.get("inviteId")));
    refresh();
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}

export async function removeMemberAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await removeMember(getDb(), user, String(formData.get("userId")));
    refresh();
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}
