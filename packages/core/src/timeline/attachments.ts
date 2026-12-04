import { newId, schema, type Db, type Transaction } from "@leadline/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import type { FileStore } from "../providers/file-store.ts";
import { asActor, found } from "../records/shared.ts";
import type { Member } from "../workspaces/membership.ts";
import { detectFileType, extensionOf } from "./file-type.ts";

const { attachments, interactions } = schema;

/** 25 MiB, the bucket's limit too. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/** How long a viewing link works. */
export const SIGNED_URL_SECONDS = 5 * 60;

export const attachmentUpload = z.object({
  interactionId: z.uuid({ error: "Choose a timeline entry." }),
  fileName: z
    .string()
    .trim()
    .min(1, { error: "The file needs a name." })
    .max(200, { error: "Use a file name under 200 characters." })
    // Keep only the name: no folders from the uploader's computer.
    .transform((name) => name.split(/[\\/]/).at(-1) ?? name),
});

export interface AttachmentView {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** The timeline entry, if it's in the actor's workspace. */
export async function findInteraction(tx: Transaction, actor: Member, id: string) {
  const [row] = await tx
    .select({ id: interactions.id, occurredAt: interactions.occurredAt, type: interactions.type })
    .from(interactions)
    .where(and(eq(interactions.id, id), eq(interactions.workspaceId, actor.workspaceId)));
  if (!row) throw new NotFoundError("That timeline entry wasn't found.");
  return row;
}

/**
 * Attaches a file to a timeline entry. The type is read from the content (an allowlist of
 * documents, images, audio and plain text) and must agree with the file's name; anything else,
 * such as a program renamed to look like a PDF, is refused. The row and the stored file go
 * together: if the upload fails, the row is rolled back.
 */
export async function addAttachment(
  db: Db,
  actor: Member,
  input: unknown,
  bytes: Uint8Array,
  store: FileStore,
): Promise<AttachmentView> {
  assertCan(actor, "activities.log");
  const { interactionId, fileName } = attachmentUpload.parse(input);
  if (bytes.length === 0) throw new ValidationError("That file is empty.");
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new ValidationError("Files can be up to 25 MB.");
  }
  const type = detectFileType(bytes);
  if (!type) {
    throw new ValidationError(
      "That kind of file can't be attached. Use a PDF, an image, an Office document, audio or plain text.",
    );
  }
  if (!type.extensions.includes(extensionOf(fileName))) {
    throw new ValidationError(
      `This file's content is a ${type.label}, which doesn't match its name. Check the file and try again.`,
    );
  }
  return asActor(db, actor, async (tx) => {
    const entry = await findInteraction(tx, actor, interactionId);
    const id = newId();
    const storagePath = `${actor.workspaceId}/${id}`;
    const [row] = await tx
      .insert(attachments)
      .values({
        id,
        workspaceId: actor.workspaceId,
        interactionId: entry.id,
        interactionOccurredAt: entry.occurredAt,
        fileName,
        contentType: type.contentType,
        sizeBytes: bytes.length,
        storagePath,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning({
        id: attachments.id,
        fileName: attachments.fileName,
        contentType: attachments.contentType,
        sizeBytes: attachments.sizeBytes,
      });
    await store.put(storagePath, bytes, type.contentType);
    return found(row, "attachment");
  });
}

/** A short-lived link to view an attachment, for people in its workspace. */
export async function attachmentUrl(
  db: Db,
  actor: Member,
  input: unknown,
  store: FileStore,
): Promise<string> {
  assertCan(actor, "records.read");
  const { id } = z.object({ id: z.uuid() }).parse(input);
  const row = await asActor(db, actor, async (tx) => {
    const [match] = await tx
      .select({ storagePath: attachments.storagePath, fileName: attachments.fileName })
      .from(attachments)
      .where(and(eq(attachments.id, id), eq(attachments.workspaceId, actor.workspaceId)));
    return match;
  });
  if (!row) throw new NotFoundError("That file wasn't found.");
  return store.signedUrl(row.storagePath, SIGNED_URL_SECONDS, row.fileName);
}
