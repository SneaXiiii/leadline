"use server";

import { refresh } from "next/cache";
import { getDb } from "@/db";
import { seed } from "@/db/seed";
import { enqueue } from "@/jobs";
import { getQueue } from "@/jobs/client";
import { requireRole } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { advanceClock, resetClock, syncClock } from "@/lib/dev/clock";
import { devToolsEnabled } from "@/lib/env";
import { isFlagName, setFlag } from "@/lib/flags";

/** Every dev tools action starts here. The proxy already hides /dev in production; this is the second lock. */
async function requireDevTools() {
  if (!devToolsEnabled()) throw new Error("Dev tools are switched off in production");
  return requireUser();
}

function wholeNumber(value: FormDataEntryValue | null, min: number, max: number): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`Expected a whole number from ${min} to ${max}`);
  }
  return number;
}

/** Deletes all data and loads fresh seed data. Queued jobs go too, and the clock returns to real time. */
export async function reseedAction(formData: FormData) {
  await requireDevTools();
  const leads = wholeNumber(formData.get("leads"), 0, 100_000);
  const reps = wholeNumber(formData.get("reps"), 1, 50);
  await getDb().transaction((tx) => seed(tx, { leads, reps }));
  await (await getQueue()).deleteAllJobs();
  await syncClock(getDb());
  refresh();
}

export async function advanceClockAction(formData: FormData) {
  await requireDevTools();
  const minutes = wholeNumber(formData.get("minutes"), 1, 60 * 24 * 365);
  await advanceClock(getDb(), minutes * 60_000);
  refresh();
}

export async function resetClockAction() {
  await requireDevTools();
  await resetClock(getDb());
  refresh();
}

export async function runTestJobAction(formData: FormData) {
  await requireDevTools();
  const fail = formData.get("fail");
  await enqueue(await getQueue(), "dev.test", fail === "once" || fail === "always" ? { fail } : {});
  refresh();
}

export async function setFlagAction(formData: FormData) {
  const user = requireRole(await requireDevTools(), "rep");
  const flag = formData.get("flag");
  if (!isFlagName(flag)) throw new Error("Unknown flag");
  await setFlag(getDb(), user.membership.workspaceId, flag, formData.get("enabled") === "true");
  refresh();
}

export async function refreshAction() {
  await requireDevTools();
  refresh();
}
