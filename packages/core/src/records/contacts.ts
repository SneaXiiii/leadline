import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { emailFields, phoneFields } from "../normalize/record-fields.ts";
import { assertCan } from "../permissions/permissions.ts";
import { archiveInput, contactCreate, contactUpdate } from "../schemas/records.ts";
import { checkCustomFields } from "../custom-fields/definitions.ts";
import type { Member } from "../workspaces/membership.ts";
import {
  archiveRow,
  asActor,
  assertLinkable,
  assertUnchanged,
  assertVersion,
  auditCreated,
  owned,
  found,
  saveChanges,
  workspaceCountry,
} from "./shared.ts";

const { accounts, contacts } = schema;
export type Contact = typeof contacts.$inferSelect;

async function lockContact(tx: Transaction, actor: Member, id: string): Promise<Contact> {
  const [row] = await tx
    .select()
    .from(contacts)
    .where(
      and(eq(contacts.id, id), eq(contacts.workspaceId, actor.workspaceId), notArchived(contacts)),
    )
    .for("update");
  return found(row, "contact");
}

export async function createContact(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.create");
  const data = contactCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
    const values = {
      customFields: await checkCustomFields(tx, actor, "contact", data.customFields, null),
      firstName: data.firstName,
      lastName: data.lastName,
      ...emailFields(data.email),
      ...phoneFields(data.phone, data.phoneCountry, await workspaceCountry(tx, actor.workspaceId)),
      title: data.title ?? null,
      accountId: data.accountId ?? null,
      lifecycleStage: data.lifecycleStage ?? "lead",
      timezone: data.timezone ?? null,
    };
    const [row] = await tx
      .insert(contacts)
      .values({ ...owned(actor), ...values })
      .returning();
    const contact = found(row, "contact");
    await auditCreated(tx, actor, "contact", contact);
    return contact;
  });
}

export async function updateContact(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.update");
  const { id, version, expected, ...data } = contactUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockContact(tx, actor, id);
    assertVersion(before.version, version);
    await assertUnchanged(tx, "contact", before, expected);
    const patch: Partial<Contact> = {};
    for (const key of ["firstName", "lastName", "title", "lifecycleStage", "timezone"] as const) {
      if (data[key] !== undefined) Object.assign(patch, { [key]: data[key] });
    }
    if (data.email !== undefined) Object.assign(patch, emailFields(data.email));
    if (data.accountId !== undefined) {
      await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
      patch.accountId = data.accountId;
    }
    if (data.phone !== undefined || data.phoneCountry !== undefined) {
      Object.assign(
        patch,
        phoneFields(
          data.phone !== undefined ? data.phone : before.phoneRaw,
          data.phoneCountry !== undefined ? data.phoneCountry : before.phoneCountry,
          await workspaceCountry(tx, actor.workspaceId),
        ),
      );
    }
    if (data.customFields !== undefined) {
      patch.customFields = await checkCustomFields(
        tx,
        actor,
        "contact",
        data.customFields,
        before.customFields,
      );
    }
    return saveChanges(tx, actor, "contact", before, patch, (set) =>
      tx.update(contacts).set(set).where(eq(contacts.id, id)).returning(),
    );
  });
}

export async function archiveContact(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.archive");
  const { id, version } = archiveInput.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockContact(tx, actor, id);
    assertVersion(before.version, version);
    await archiveRow(tx, actor, "contact", before, (set) =>
      tx.update(contacts).set(set).where(eq(contacts.id, id)),
    );
  });
}

export async function getContact(db: Db, actor: Member, id: string) {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.id, id),
          eq(contacts.workspaceId, actor.workspaceId),
          notArchived(contacts),
        ),
      );
    return found(row, "contact");
  });
}

/** A simple search by name or email; the full list views (filters, paging) are task 2.4. */
export async function listContacts(
  db: Db,
  actor: Member,
  options: { search?: string; limit?: number } = {},
) {
  assertCan(actor, "records.read");
  const q = options.search ? `%${options.search}%` : undefined;
  return asActor(db, actor, (tx) =>
    tx
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, actor.workspaceId),
          notArchived(contacts),
          q
            ? or(
                ilike(contacts.firstName, q),
                ilike(contacts.lastName, q),
                ilike(contacts.emailNormalized, q),
              )
            : undefined,
        ),
      )
      .orderBy(asc(contacts.lastName), asc(contacts.firstName))
      .limit(Math.min(options.limit ?? 50, 200)),
  );
}
