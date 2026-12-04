import { schema, type Db } from "@leadline/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { asActor, found } from "../records/shared.ts";
import type { Member } from "../workspaces/membership.ts";
import { findInteraction } from "./attachments.ts";
import { detectFileType, extensionOf } from "./file-type.ts";
import { writeOutboxEvent } from "./log-activity.ts";
import {
  TRANSCRIPT_FORMATS,
  TranscriptReadError,
  transcriptText,
  type TranscriptFormat,
} from "./transcript-text.ts";

const { transcripts } = schema;

/** 10 MiB of file; the stored text is capped at 2 million characters. */
export const MAX_TRANSCRIPT_BYTES = 10 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 2_000_000;

export const transcriptUpload = z.object({
  interactionId: z.uuid({ error: "Choose a call." }),
  fileName: z
    .string()
    .trim()
    .min(1, { error: "The file needs a name." })
    .max(200, { error: "Use a file name under 200 characters." })
    .transform((name) => name.split(/[\\/]/).at(-1) ?? name),
});

export interface TranscriptView {
  id: string;
  interactionId: string;
  sourceFileName: string;
  format: TranscriptFormat;
  text: string;
}

const isFormat = (ext: string): ext is TranscriptFormat =>
  (TRANSCRIPT_FORMATS as readonly string[]).includes(ext);

/**
 * Adds the transcript of a call from a .txt, .docx, .vtt or .srt file, stored as plain text (cue
 * numbers, timestamps and markup removed) so it can be read and searched. One per call.
 */
export async function addTranscript(
  db: Db,
  actor: Member,
  input: unknown,
  bytes: Uint8Array,
): Promise<TranscriptView> {
  assertCan(actor, "activities.log");
  const { interactionId, fileName } = transcriptUpload.parse(input);
  const format = extensionOf(fileName);
  if (!isFormat(format)) {
    throw new ValidationError("Transcripts can be .txt, .docx, .vtt or .srt files.");
  }
  if (bytes.length === 0) throw new ValidationError("That file is empty.");
  if (bytes.length > MAX_TRANSCRIPT_BYTES) {
    throw new ValidationError("Transcript files can be up to 10 MB.");
  }
  // The content has to be what the name says: text for .txt/.vtt/.srt, a Word file for .docx.
  const detected = detectFileType(bytes);
  const expected = format === "docx" ? "docx" : "txt";
  if (!detected?.extensions.includes(expected)) {
    throw new ValidationError(`That file's content isn't a .${format} transcript.`);
  }
  let text: string;
  try {
    text = transcriptText(format, bytes);
  } catch (error) {
    if (error instanceof TranscriptReadError) throw new ValidationError(error.message);
    throw error;
  }
  if (!text) throw new ValidationError("There's no text in that file.");
  if (text.length > MAX_TRANSCRIPT_CHARS) {
    throw new ValidationError("That transcript is too long to store.");
  }

  return asActor(db, actor, async (tx) => {
    const call = await findInteraction(tx, actor, interactionId);
    if (call.type !== "call") throw new ValidationError("Transcripts go on calls.");
    const [existing] = await tx
      .select({ id: transcripts.id })
      .from(transcripts)
      .where(eq(transcripts.interactionId, call.id));
    if (existing) throw new ConflictError("This call already has a transcript.");
    const [row] = await tx
      .insert(transcripts)
      .values({
        workspaceId: actor.workspaceId,
        interactionId: call.id,
        interactionOccurredAt: call.occurredAt,
        sourceFileName: fileName,
        format,
        text,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning({
        id: transcripts.id,
        interactionId: transcripts.interactionId,
        sourceFileName: transcripts.sourceFileName,
        format: transcripts.format,
        text: transcripts.text,
      });
    const transcript = found(row, "transcript");
    await writeOutboxEvent(tx, actor, {
      workspaceId: actor.workspaceId,
      topic: "transcript.added",
      payload: { transcriptId: transcript.id, interactionId: call.id },
    });
    return transcript;
  });
}

/** A call's transcript text, for people in its workspace. */
export async function getTranscript(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<TranscriptView> {
  assertCan(actor, "records.read");
  const { id } = z.object({ id: z.uuid() }).parse(input);
  const row = await asActor(db, actor, async (tx) => {
    const [match] = await tx
      .select({
        id: transcripts.id,
        interactionId: transcripts.interactionId,
        sourceFileName: transcripts.sourceFileName,
        format: transcripts.format,
        text: transcripts.text,
      })
      .from(transcripts)
      .where(and(eq(transcripts.id, id), eq(transcripts.workspaceId, actor.workspaceId)));
    return match;
  });
  if (!row) throw new NotFoundError("That transcript wasn't found.");
  return row;
}
