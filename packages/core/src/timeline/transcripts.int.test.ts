import { createWorkspaceDefaults, schema, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser, makeDocx } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import { FakeClock } from "../providers/clock.ts";
import { createContact } from "../records/contacts.ts";
import { findMember } from "../workspaces/membership.ts";
import { logActivity } from "./log-activity.ts";
import { listTimeline } from "./timeline.ts";
import { addTranscript, getTranscript } from "./transcripts.ts";

const clock = new FakeClock("2026-12-04T10:00:00Z");
const encode = (text: string) => new TextEncoder().encode(text);

const VTT = `WEBVTT

1
00:00:00.500 --> 00:00:03.000
<v Sara>Hi, I saw the brochure for the solar inverter.

2
00:00:03.200 --> 00:00:07.000
<v Agent>Great, the 5 kW model ships next week.
`;

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  const contact = await createContact(db, actor, { firstName: "Sara" });
  const record = { type: "contact", id: contact.id } as const;
  const call = await logActivity(
    db,
    actor,
    { type: "call", record, callOutcome: "connected" },
    { clock },
  );
  return { actor, contact, record, call };
}

describe("transcripts (task 3.5)", () => {
  test("a .vtt file is saved as clean text linked to the call", async ({ db }) => {
    const { actor, record, call } = await setUp(db);
    const transcript = await addTranscript(
      db,
      actor,
      { interactionId: call.id, fileName: "sara-call.vtt" },
      encode(VTT),
    );
    expect(transcript).toMatchObject({
      interactionId: call.id,
      sourceFileName: "sara-call.vtt",
      format: "vtt",
      text: "Sara: Hi, I saw the brochure for the solar inverter.\nAgent: Great, the 5 kW model ships next week.",
    });
    const [row] = await db
      .select()
      .from(schema.transcripts)
      .where(eq(schema.transcripts.id, transcript.id));
    expect(row?.interactionOccurredAt).toEqual(call.occurredAt);
    expect(row?.text).not.toMatch(/-->|WEBVTT|<v/);

    const timeline = await listTimeline(db, actor, { record });
    expect(timeline.entries[0]?.transcript).toEqual({
      id: transcript.id,
      sourceFileName: "sara-call.vtt",
    });
    expect((await getTranscript(db, actor, { id: transcript.id })).text).toContain("solar");
    expect(
      await db.$count(schema.outboxEvents, eq(schema.outboxEvents.topic, "transcript.added")),
    ).toBe(1);
  });

  test(".docx, .srt and .txt work too", async ({ db }) => {
    const { actor, record } = await setUp(db);
    const files = [
      ["notes.docx", makeDocx(["Agent: Hello", "Sara: Hi there"]), "Agent: Hello\nSara: Hi there"],
      ["call.srt", encode("1\n00:00:01,000 --> 00:00:02,000\nHello\n"), "Hello"],
      ["call.txt", encode("Agent: Hello\n"), "Agent: Hello"],
    ] as const;
    for (const [fileName, bytes, text] of files) {
      const call = await logActivity(db, actor, { type: "call", record }, { clock });
      const saved = await addTranscript(db, actor, { interactionId: call.id, fileName }, bytes);
      expect(saved.text).toBe(text);
    }
  });

  test("only calls, one each, and only real transcript files", async ({ db }) => {
    const { actor, record, call } = await setUp(db);
    const note = await logActivity(db, actor, { type: "note", record, body: "x" }, { clock });
    await expect(
      addTranscript(db, actor, { interactionId: note.id, fileName: "a.txt" }, encode("Hello")),
    ).rejects.toThrow("Transcripts go on calls.");

    await addTranscript(db, actor, { interactionId: call.id, fileName: "a.txt" }, encode("Hi"));
    await expect(
      addTranscript(db, actor, { interactionId: call.id, fileName: "b.txt" }, encode("Hi")),
    ).rejects.toThrow(ConflictError);

    const other = await logActivity(db, actor, { type: "call", record }, { clock });
    const upload = (fileName: string, bytes: Uint8Array) =>
      addTranscript(db, actor, { interactionId: other.id, fileName }, bytes);
    await expect(upload("call.pdf", encode("%PDF-1.7"))).rejects.toThrow(
      "Transcripts can be .txt, .docx, .vtt or .srt files.",
    );
    await expect(upload("call.docx", encode("just text"))).rejects.toThrow(ValidationError);
    await expect(upload("call.vtt", new Uint8Array([0x4d, 0x5a, 0, 1, 2]))).rejects.toThrow(
      ValidationError,
    );
    await expect(upload("call.vtt", encode("WEBVTT\n\n"))).rejects.toThrow(
      "There's no text in that file.",
    );
  });

  test("other workspaces can't add to or read your transcripts", async ({ db }) => {
    const { actor, call } = await setUp(db);
    const saved = await addTranscript(
      db,
      actor,
      { interactionId: call.id, fileName: "a.txt" },
      encode("Private"),
    );
    const other = await setUp(db);
    await expect(getTranscript(db, other.actor, { id: saved.id })).rejects.toThrow(NotFoundError);
    await expect(
      addTranscript(db, other.actor, { interactionId: call.id, fileName: "b.txt" }, encode("x")),
    ).rejects.toThrow(NotFoundError);
  });
});
