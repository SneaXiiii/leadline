import { createWorkspaceDefaults, schema, withUser, type Transaction } from "@leadline/db";
import {
  addMember,
  createUser,
  createWorkspaceWithUser,
  readFixture,
  type FixtureName,
} from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { archiveFieldDefinition, createFieldDefinition } from "../custom-fields/definitions.ts";
import { ConflictError, ForbiddenError, ValidationError } from "../errors.ts";
import { MemoryFileStore } from "../providers/file-store.ts";
import { findMember, type Member } from "../workspaces/membership.ts";
import { chooseImportTab, uploadImport } from "./imports.ts";
import { importMappingSuggestion, saveImportMapping } from "./mapping.ts";

async function memberOf(db: Transaction, userId: string): Promise<Member> {
  const member = await findMember(db, userId);
  if (!member) throw new Error("no member");
  return member;
}

async function setUp(db: Transaction) {
  const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
  await createWorkspaceDefaults(db, workspaceId, user.id);
  const admin = await memberOf(db, user.id);
  const person = await createUser(db);
  await addMember(db, workspaceId, person.id, "member");
  const member = await memberOf(db, person.id);
  const store = new MemoryFileStore();
  const upload = (by: Member, fixture: FixtureName) =>
    uploadImport(db, by, { fileName: fixture }, readFixture(fixture), store);
  return { admin, member, store, upload };
}

const CLEAN_GUESS = {
  "First name": "firstName",
  "Last name": "lastName",
  Company: "companyName",
  Email: "email",
  Phone: "phone",
  Source: "source",
};

describe("mapping columns (task 4.5)", () => {
  test("a guess first; the saved mapping is reused for the same columns", async ({ db }) => {
    const { admin, upload } = await setUp(db);
    const first = await upload(admin, "clean-leads.csv");
    const guess = await importMappingSuggestion(db, admin, { id: first.id });
    expect(guess).toMatchObject({ target: "lead", from: "guess", mapping: CLEAN_GUESS });
    expect(guess.fields.map((f) => f.key)).toContain("source");

    // Leave out Source; the import keeps what was chosen.
    const { Source: _skipped, ...chosen } = CLEAN_GUESS;
    const saved = await saveImportMapping(db, admin, {
      id: first.id,
      target: "lead",
      mapping: chosen,
    });
    expect(saved).toMatchObject({ target: "lead", mapping: chosen, status: "uploaded" });
    expect(await importMappingSuggestion(db, admin, { id: first.id })).toMatchObject({
      from: "this-import",
      mapping: chosen,
    });

    // The same sheet again: the saved mapping, not a fresh guess.
    const again = await upload(admin, "clean-leads.csv");
    expect(await importMappingSuggestion(db, admin, { id: again.id })).toMatchObject({
      target: "lead",
      from: "saved",
      mapping: chosen,
    });
    // Asking for contacts instead gives a guess for contacts.
    const asContacts = await importMappingSuggestion(db, admin, {
      id: again.id,
      target: "contact",
    });
    expect(asContacts).toMatchObject({ target: "contact", from: "guess" });
    expect(asContacts.mapping).not.toHaveProperty("Source");

    // Saving again updates the one saved mapping for these columns.
    await saveImportMapping(db, admin, { id: again.id, target: "lead", mapping: CLEAN_GUESS });
    const mappings = await db
      .select()
      .from(schema.importMappings)
      .where(eq(schema.importMappings.workspaceId, admin.workspaceId));
    expect(mappings).toHaveLength(1);
    expect(mappings[0]).toMatchObject({ mapping: CLEAN_GUESS, version: 2 });

    // Another workspace starts from its own guess.
    const stranger = await setUp(db);
    const theirs = await stranger.upload(stranger.admin, "clean-leads.csv");
    expect(await importMappingSuggestion(db, stranger.admin, { id: theirs.id })).toMatchObject({
      from: "guess",
    });
  });

  test("columns map to custom fields; a removed field drops out of a saved mapping", async ({
    db,
  }) => {
    const { admin, upload } = await setUp(db);
    const city = await createFieldDefinition(db, admin, {
      recordType: "lead",
      label: "City",
      type: "text",
    });
    const sheet = await upload(admin, "clean-leads.csv");
    const guess = await importMappingSuggestion(db, admin, { id: sheet.id });
    expect(guess.mapping).toMatchObject({ City: "custom.city" });
    expect(guess.fields).toContainEqual({ key: "custom.city", label: "City", group: "custom" });
    await saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping: guess.mapping });

    await archiveFieldDefinition(db, admin, { id: city.id });
    const again = await upload(admin, "clean-leads.csv");
    const reused = await importMappingSuggestion(db, admin, { id: again.id });
    expect(reused.from).toBe("saved");
    expect(reused.mapping).toEqual(CLEAN_GUESS);
  });

  test("a workbook's other tab can be chosen, with its own headers", async ({ db }) => {
    const { admin, store, upload } = await setUp(db);
    const book = await upload(admin, "multi-tab.xlsx");
    expect(book.sample).toHaveLength(3);
    await saveImportMapping(db, admin, {
      id: book.id,
      target: "lead",
      mapping: { "First name": "firstName" },
    });
    const contacts = await chooseImportTab(db, admin, { id: book.id, tab: "Contacts" }, store);
    expect(contacts).toMatchObject({
      tab: "Contacts",
      headers: ["Full name", "Email", "Phone", "Company", "Job title"],
      headerRow: 3,
      totalRows: 60,
      target: null,
      mapping: {},
    });
    expect(contacts.sample[0]).toHaveLength(5);
    expect(
      await importMappingSuggestion(db, admin, { id: book.id, target: "contact" }),
    ).toMatchObject({
      from: "guess",
      mapping: {
        "Full name": "fullName",
        Email: "email",
        Phone: "phone",
        Company: "companyName",
        "Job title": "title",
      },
    });

    await expect(
      chooseImportTab(db, admin, { id: book.id, tab: "Read me" }, store),
    ).rejects.toThrow('There are no rows to import in the "Read me" tab.');
    await expect(chooseImportTab(db, admin, { id: book.id, tab: "Nope" }, store)).rejects.toThrow(
      'There\'s no tab called "Nope"',
    );
    const csv = await upload(admin, "clean-leads.csv");
    await expect(chooseImportTab(db, admin, { id: csv.id, tab: "Leads" }, store)).rejects.toThrow(
      ValidationError,
    );
  });

  test("bad mappings, members, and imports that already ran are refused", async ({ db }) => {
    const { admin, member, store, upload } = await setUp(db);
    const sheet = await upload(admin, "clean-leads.csv");
    await expect(
      saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping: { Email: "email" } }),
    ).rejects.toThrow("each lead's name or company");
    expect(await db.$count(schema.importMappings)).toBe(0);

    await expect(importMappingSuggestion(db, member, { id: sheet.id })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      saveImportMapping(db, member, { id: sheet.id, target: "lead", mapping: CLEAN_GUESS }),
    ).rejects.toThrow(ForbiddenError);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.userId, (as) =>
        as.insert(schema.importMappings).values({
          workspaceId: member.workspaceId,
          createdBy: member.userId,
          headersKey: "a",
          headers: ["a"],
          target: "lead",
          mapping: {},
        }),
      ),
    );
    expect(refused).toMatch(/row-level security/);

    await db
      .update(schema.imports)
      .set({ status: "running" })
      .where(eq(schema.imports.id, sheet.id));
    await expect(
      saveImportMapping(db, admin, { id: sheet.id, target: "lead", mapping: CLEAN_GUESS }),
    ).rejects.toThrow(ConflictError);
    await expect(chooseImportTab(db, admin, { id: sheet.id, tab: "x" }, store)).rejects.toThrow(
      ConflictError,
    );
  });
});
