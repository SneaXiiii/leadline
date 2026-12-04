import { createWorkspaceDefaults, type Transaction } from "@leadline/db";
import { createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { describe, expect } from "vitest";
import { FakeClock } from "../providers/clock.ts";
import { createAccount } from "../records/accounts.ts";
import { archiveContact, createContact } from "../records/contacts.ts";
import { createLead } from "../records/leads.ts";
import { logActivity } from "../timeline/log-activity.ts";
import { addTranscript } from "../timeline/transcripts.ts";
import { findMember } from "../workspaces/membership.ts";
import { MATCH_END, MATCH_START } from "../schemas/search.ts";
import { searchEverything } from "./search.ts";

const clock = new FakeClock("2026-12-04T10:00:00Z");
const encode = (text: string) => new TextEncoder().encode(text);

async function setUp(db: Transaction, role: "admin" | "member" = "member") {
  const { workspaceId, user } = await createWorkspaceWithUser(db, role);
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const actor = await findMember(db, user.id);
  if (!actor) throw new Error("no member");
  return actor;
}

describe("search (task 3.7)", () => {
  test("a word that appears only in a transcript finds its contact", async ({ db }) => {
    const actor = await setUp(db);
    const contact = await createContact(db, actor, { firstName: "Sara", lastName: "Malik" });
    const call = await logActivity(
      db,
      actor,
      { type: "call", record: { type: "contact", id: contact.id }, callOutcome: "connected" },
      { clock },
    );
    await addTranscript(
      db,
      actor,
      { interactionId: call.id, fileName: "call.txt" },
      encode("Sara: We need a quote for the photovoltaic panels on the warehouse roof."),
    );

    const results = await searchEverything(db, actor, { q: "photovoltaic" });
    expect(results.contacts).toEqual([]);
    expect(results.activities).toEqual([]);
    expect(results.transcripts).toHaveLength(1);
    expect(results.transcripts[0]).toMatchObject({
      interactionId: call.id,
      type: "call",
      record: { type: "contact", id: contact.id, name: "Sara Malik" },
    });
    expect(results.transcripts[0]?.snippet).toContain(`${MATCH_START}photovoltaic${MATCH_END}`);
  });

  test("names by part of the name or a near-miss spelling, contacts by email", async ({ db }) => {
    const actor = await setUp(db);
    const company = await createAccount(db, actor, { name: "Indus Textiles", city: "Lahore" });
    const contact = await createContact(db, actor, {
      firstName: "Imran",
      lastName: "Qureshi",
      email: "imran@indus.example",
      accountId: company.id,
    });
    const lead = await createLead(db, actor, { firstName: "Ayesha", companyName: "Karachi Foods" });

    expect((await searchEverything(db, actor, { q: "qures" })).contacts).toEqual([
      { type: "contact", id: contact.id, name: "Imran Qureshi", detail: "imran@indus.example" },
    ]);
    expect((await searchEverything(db, actor, { q: "Imran Qureshy" })).contacts[0]?.id).toBe(
      contact.id,
    );
    expect((await searchEverything(db, actor, { q: "IMRAN@INDUS" })).contacts[0]?.id).toBe(
      contact.id,
    );
    expect((await searchEverything(db, actor, { q: "textile" })).companies).toEqual([
      { type: "account", id: company.id, name: "Indus Textiles", detail: "Lahore" },
    ]);
    expect((await searchEverything(db, actor, { q: "karachi foods" })).leads).toEqual([
      { type: "lead", id: lead.id, name: "Ayesha", detail: "Karachi Foods" },
    ]);
  });

  test("notes are found by their words and filed under their record", async ({ db }) => {
    const actor = await setUp(db);
    const company = await createAccount(db, actor, { name: "Ravi Steel" });
    const note = await logActivity(
      db,
      actor,
      {
        type: "note",
        record: { type: "account", id: company.id },
        body: "Wants galvanised sheets.",
      },
      { clock },
    );
    const { activities } = await searchEverything(db, actor, { q: "galvanised" });
    expect(activities).toMatchObject([
      { interactionId: note.id, type: "note", record: { type: "account", id: company.id } },
    ]);
  });

  test("wildcards in the query are taken literally", async ({ db }) => {
    const actor = await setUp(db);
    await createContact(db, actor, { firstName: "Bilal" });
    expect((await searchEverything(db, actor, { q: "%%" })).contacts).toEqual([]);
    expect((await searchEverything(db, actor, { q: "__" })).contacts).toEqual([]);
  });

  test("archived records and other workspaces are left out", async ({ db }) => {
    const actor = await setUp(db, "admin");
    const kept = await createContact(db, actor, { firstName: "Zainab", lastName: "Ahmed" });
    const gone = await createContact(db, actor, { firstName: "Zainab", lastName: "Hussain" });
    await logActivity(
      db,
      actor,
      { type: "note", record: { type: "contact", id: gone.id }, body: "Archived zebra" },
      { clock },
    );
    await archiveContact(db, actor, { id: gone.id });
    await logActivity(
      db,
      actor,
      { type: "note", record: { type: "contact", id: kept.id }, body: "Confidential zebra" },
      { clock },
    );

    const mine = await searchEverything(db, actor, { q: "zainab" });
    expect(mine.contacts.map((c) => c.id)).toEqual([kept.id]);
    const notes = await searchEverything(db, actor, { q: "zebra" });
    expect(notes.activities.map((a) => a.record?.id)).toEqual([kept.id]);

    const stranger = await setUp(db);
    const theirs = await searchEverything(db, stranger, { q: "zainab" });
    expect(theirs.contacts).toEqual([]);
    expect((await searchEverything(db, stranger, { q: "zebra" })).activities).toEqual([]);
  });

  test("a query needs at least 2 characters", async ({ db }) => {
    const actor = await setUp(db);
    await expect(searchEverything(db, actor, { q: " a " })).rejects.toThrow(
      "Type at least 2 characters.",
    );
  });
});
