import { schema, type Db } from "@leadline/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { mergedIds } from "../duplicates/duplicates.ts";
import { asActor } from "../records/shared.ts";
import type { ListType } from "../schemas/lists.ts";
import { timelineQuery, type InteractionTypeName } from "../schemas/timeline.ts";
import type { Member } from "../workspaces/membership.ts";

const { attachments, interactions, transcripts, users } = schema;

export interface TimelineEntry {
  id: string;
  occurredAt: Date;
  type: InteractionTypeName;
  direction: "inbound" | "outbound" | null;
  subject: string | null;
  body: string;
  callOutcome: string | null;
  durationSeconds: number | null;
  author: string;
  attachments: { id: string; fileName: string; contentType: string; sizeBytes: number }[];
  transcript: { id: string; sourceFileName: string } | null;
}

export interface TimelinePage {
  entries: TimelineEntry[];
  nextCursor: string | null;
}

const LINK = {
  contact: interactions.contactId,
  account: interactions.accountId,
  lead: interactions.leadId,
  deal: interactions.dealId,
  case: interactions.caseId,
} satisfies Record<ListType, unknown>;

function encode(occurredAt: Date, id: string) {
  return Buffer.from(JSON.stringify([occurredAt.toISOString(), id])).toString("base64url");
}

function decode(cursor: string): [string, string] {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      Array.isArray(value) &&
      typeof value[0] === "string" &&
      typeof value[1] === "string" &&
      !Number.isNaN(Date.parse(value[0]))
    ) {
      return [value[0], value[1]];
    }
  } catch {
    // Falls through to the validation error below.
  }
  throw new ValidationError("That page link is no longer valid. Reload the page.");
}

/**
 * A record's timeline, newest first, with who logged each entry and its files. A company's
 * timeline includes entries logged on its contacts, deals and cases (they're filed under it).
 */
export async function listTimeline(db: Db, actor: Member, input: unknown): Promise<TimelinePage> {
  assertCan(actor, "records.read");
  const { record, cursor, limit = 25 } = timelineQuery.parse(input);
  return asActor(db, actor, async (tx) => {
    // A contact or lead also shows the timelines of records merged into it (task 4.9).
    const recordIds =
      record.type === "contact" || record.type === "lead"
        ? [record.id, ...(await mergedIds(tx, record.type, record.id))]
        : [record.id];
    const conditions = [
      eq(interactions.workspaceId, actor.workspaceId),
      inArray(LINK[record.type], recordIds),
    ];
    if (cursor) {
      const [at, id] = decode(cursor);
      conditions.push(
        sql`(${interactions.occurredAt}, ${interactions.id}) < (${at}::timestamptz, ${id}::uuid)`,
      );
    }
    const rows = await tx
      .select({
        id: interactions.id,
        occurredAt: interactions.occurredAt,
        type: interactions.type,
        direction: interactions.direction,
        subject: interactions.subject,
        body: interactions.body,
        callOutcome: interactions.callOutcome,
        durationSeconds: interactions.durationSeconds,
        author: sql<string>`coalesce(nullif(${users.fullName}, ''), ${users.email}, 'Someone')`,
      })
      .from(interactions)
      .leftJoin(users, eq(users.id, interactions.createdBy))
      .where(and(...conditions))
      .orderBy(desc(interactions.occurredAt), desc(interactions.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const ids = page.map((r) => r.id);
    const files = ids.length
      ? await tx
          .select({
            id: attachments.id,
            interactionId: attachments.interactionId,
            fileName: attachments.fileName,
            contentType: attachments.contentType,
            sizeBytes: attachments.sizeBytes,
          })
          .from(attachments)
          .where(
            and(
              eq(attachments.workspaceId, actor.workspaceId),
              inArray(attachments.interactionId, ids),
            ),
          )
          .orderBy(attachments.createdAt)
      : [];
    const texts = ids.length
      ? await tx
          .select({
            id: transcripts.id,
            interactionId: transcripts.interactionId,
            sourceFileName: transcripts.sourceFileName,
          })
          .from(transcripts)
          .where(
            and(
              eq(transcripts.workspaceId, actor.workspaceId),
              inArray(transcripts.interactionId, ids),
            ),
          )
      : [];
    const last = page.at(-1);
    return {
      entries: page.map((row) => {
        const transcript = texts.find((t) => t.interactionId === row.id);
        return {
          ...row,
          attachments: files
            .filter((f) => f.interactionId === row.id)
            .map(({ interactionId: _, ...file }) => file),
          transcript: transcript
            ? { id: transcript.id, sourceFileName: transcript.sourceFileName }
            : null,
        };
      }),
      nextCursor: rows.length > limit && last ? encode(last.occurredAt, last.id) : null,
    };
  });
}
