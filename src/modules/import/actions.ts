"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { enqueue } from "@/jobs";
import { getQueue } from "@/jobs/client";
import { requireUser } from "@/lib/auth/session";
import { userMessage } from "@/lib/errors";
import { getProviders } from "@/providers";
import { customTarget, SKIP, type ColumnMapping } from "./mapping";
import {
  connectSheet,
  createUpload,
  finishUpload,
  getImport,
  setSheetOptions,
  startImport,
} from "./service";

export type FormState = { error?: string };

// Every action starts from the signed-in user; the service functions check their role.

/** Step 1 of an upload: checks the file's name and size and returns where to send it. */
export async function createUploadAction(input: {
  fileName: string;
  size: number;
}): Promise<{ importId: string; uploadUrl: string } | { error: string }> {
  const user = await requireUser();
  try {
    return await createUpload(getDb(), getProviders().files, user, {
      fileName: String(input.fileName),
      size: Number(input.size),
    });
  } catch (err) {
    return { error: userMessage(err) };
  }
}

/** Step 2, after the browser has sent the file to storage: reads it and opens the mapping screen. */
export async function finishUploadAction(importId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await finishUpload(getDb(), getProviders(), user, String(importId));
  } catch (err) {
    return { error: userMessage(err) };
  }
  redirect(`/import/${importId}`);
}

export async function connectSheetAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  let importId: string;
  try {
    const row = await connectSheet(getDb(), getProviders(), user, {
      link: String(formData.get("link") ?? ""),
    });
    importId = row.id;
  } catch (err) {
    return { error: userMessage(err) };
  }
  redirect(`/import/${importId}`);
}

export async function setSheetOptionsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const tab = formData.get("tab");
    const headerRow = formData.get("headerRow");
    await setSheetOptions(getDb(), getProviders(), user, String(formData.get("importId")), {
      tab: typeof tab === "string" && tab ? tab : undefined,
      headerRow: typeof headerRow === "string" && headerRow ? Number(headerRow) : undefined,
    });
    refresh();
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}

/** Saves the mapping from the wizard and hands the import to the worker. */
export async function startImportAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const importId = String(formData.get("importId"));
  try {
    const db = getDb();
    const row = await getImport(db, user, importId);
    // The form names its fields by column position; headers can contain any character.
    const mapping: ColumnMapping = {};
    row.headers.forEach((header, index) => {
      const target = String(formData.get(`target.${index}`) ?? SKIP);
      mapping[header] =
        target === "custom"
          ? customTarget(String(formData.get(`custom.${index}`) ?? "").trim())
          : target;
    });
    const queue = await getQueue();
    await startImport(
      db,
      user,
      importId,
      { mapping, defaultCountry: String(formData.get("defaultCountry") ?? "") },
      (id) => enqueue(queue, "import.run", { importId: id }),
    );
    refresh();
    return {};
  } catch (err) {
    return { error: userMessage(err) };
  }
}
