import { notArchived, schema, withUser } from "@leadline/db";
import {
  addMember,
  createAccountRecord,
  createCaseSettings,
  createContactRecord,
  createPipelineRecord,
  createUser,
  createWorkspaceWithUser,
} from "@leadline/testing";
import { rejectedBy, test } from "@leadline/testing/db";
import { and, eq } from "drizzle-orm";
import { describe, expect } from "vitest";

const { cases, consents, contacts, deals, fieldDefinitions, leads, pipelines, workspaces } = schema;

describe("record constraints reject bad rows", () => {
  test("contacts", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db);
    const other = await createWorkspaceWithUser(db);
    const theirAccount = await createAccountRecord(db, other.workspaceId);

    const cases_: [string, Partial<typeof contacts.$inferInsert>][] = [
      ["contacts_has_a_name", { firstName: " ", lastName: "" }],
      ["contacts_email_normalized_lower", { emailNormalized: "Sara@Example.com" }],
      ["contacts_email_shape", { emailNormalized: "not an email" }],
      ["contacts_phone_e164", { phoneE164: "03001234567" }],
      ["contacts_phone_country_iso", { phoneCountry: "Pakistan" }],
      // A contact can't point at another workspace's company.
      ["contacts_account_fk", { accountId: theirAccount.id }],
    ];
    for (const [constraint, values] of cases_) {
      const refusedBy = await rejectedBy(db, (tx) =>
        tx.insert(contacts).values({ workspaceId, firstName: "Sara", ...values }),
      );
      expect(refusedBy, constraint).toBe(constraint);
    }
  });

  test("deals: amounts, currency, and a stage from the deal's own pipeline", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db);
    const sales = await createPipelineRecord(db, workspaceId, "Sales");
    const renewals = await createPipelineRecord(db, workspaceId, "Renewals");
    const base = {
      workspaceId,
      name: "Big order",
      pipelineId: sales.pipeline.id,
      stageId: sales.stages[0]?.id ?? "",
    };

    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(deals).values({ ...base, stageId: renewals.stages[0]?.id ?? "" }),
      ),
    ).toBe("deals_stage_in_pipeline_fk");
    expect(
      await rejectedBy(db, (tx) => tx.insert(deals).values({ ...base, amountMinor: -1 })),
    ).toBe("deals_amount_not_negative");
    expect(await rejectedBy(db, (tx) => tx.insert(deals).values({ ...base, currency: "rs" }))).toBe(
      "deals_currency_iso",
    );
    await db.insert(deals).values({ ...base, amountMinor: 1_500_000, currency: "PKR" });
  });

  test("cases need a subject and someone they're about", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db);
    const { status, priority } = await createCaseSettings(db, workspaceId);
    const contact = await createContactRecord(db, workspaceId);
    const base = { workspaceId, statusId: status.id, priorityId: priority.id };

    expect(
      await rejectedBy(db, (tx) => tx.insert(cases).values({ ...base, subject: "Broken" })),
    ).toBe("cases_is_about_someone");
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(cases).values({ ...base, subject: "  ", contactId: contact.id }),
      ),
    ).toBe("cases_subject_not_blank");
  });

  test("leads, custom fields, consents and workspace settings", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db);
    const contact = await createContactRecord(db, workspaceId);

    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(leads).values({ workspaceId, firstName: "Ali", status: "converted" }),
      ),
    ).toBe("leads_converted_consistent");
    expect(await rejectedBy(db, (tx) => tx.insert(leads).values({ workspaceId }))).toBe(
      "leads_has_a_name",
    );

    const field = { workspaceId, recordType: "contact" as const, label: "Budget", key: "budget" };
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(fieldDefinitions).values({ ...field, type: "picklist" }),
      ),
    ).toBe("field_definitions_picklist_has_options");
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(fieldDefinitions).values({ ...field, key: "Budget Band", type: "text" }),
      ),
    ).toBe("field_definitions_key_shape");
    await db.insert(fieldDefinitions).values({ ...field, type: "text" });
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(fieldDefinitions).values({ ...field, type: "number" }),
      ),
    ).toBe("field_definitions_key_unique");

    await db.insert(consents).values({ workspaceId, contactId: contact.id, channel: "whatsapp" });
    expect(
      await rejectedBy(db, (tx) =>
        tx.insert(consents).values({ workspaceId, contactId: contact.id, channel: "whatsapp" }),
      ),
    ).toBe("consents_contact_channel_key");

    expect(
      await rejectedBy(db, (tx) =>
        tx
          .update(workspaces)
          .set({ defaultCountry: "Pakistan" })
          .where(eq(workspaces.id, workspaceId)),
      ),
    ).toBe("workspaces_default_country_iso");
  });
});

describe("soft delete and access", () => {
  test("a member archives a record; reads through notArchived() no longer see it", async ({
    db,
  }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
    // The member's own records: members see what they own (task 5.2).
    const kept = await createContactRecord(db, workspaceId, {
      firstName: "Kept",
      ownerId: user.id,
    });
    const gone = await createContactRecord(db, workspaceId, {
      firstName: "Gone",
      ownerId: user.id,
    });

    await withUser(db, user.id, (tx) =>
      tx.update(contacts).set({ archivedAt: new Date() }).where(eq(contacts.id, gone.id)),
    );

    const visible = await withUser(db, user.id, (tx) =>
      tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), notArchived(contacts))),
    );
    expect(visible).toEqual([{ id: kept.id }]);
    // Still stored, just archived: nothing is ever deleted.
    const [stored] = await db.select().from(contacts).where(eq(contacts.id, gone.id));
    expect(stored?.archivedAt).toBeInstanceOf(Date);
  });

  test("nobody deletes records", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    const contact = await createContactRecord(db, workspaceId);
    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, user.id, (inner) => inner.delete(contacts).where(eq(contacts.id, contact.id))),
    );
    expect(refused).toMatch(/permission denied/);
  });

  test("members can't read another workspace's records", async ({ db }) => {
    const mine = await createWorkspaceWithUser(db, "member");
    const theirs = await createWorkspaceWithUser(db, "member");
    await createContactRecord(db, theirs.workspaceId);
    await createAccountRecord(db, theirs.workspaceId);
    const seen = await withUser(db, mine.user.id, async (tx) => ({
      contacts: await tx.select().from(contacts),
      pipelines: await tx.select().from(pipelines),
    }));
    expect(seen.contacts.filter((c) => c.workspaceId === theirs.workspaceId)).toEqual([]);
    expect(seen.pipelines).toEqual([]);
  });

  test("only admins change settings such as pipelines", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    const member = await createUser(db);
    await addMember(db, workspaceId, member.id, "member");

    const refused = await rejectedBy(db, (tx) =>
      withUser(tx, member.id, (inner) =>
        inner.insert(pipelines).values({ workspaceId, name: "Mine" }),
      ),
    );
    expect(refused).toMatch(/row-level security/);
    await withUser(db, admin.id, (tx) =>
      tx.insert(pipelines).values({ workspaceId, name: "Sales" }),
    );
    const visibleToMember = await withUser(db, member.id, (tx) => tx.select().from(pipelines));
    expect(visibleToMember.map((p) => p.name)).toEqual(["Sales"]);
  });
});
