import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { emailFields, phoneFields } from "../normalize/record-fields.ts";
import { assertCan } from "../permissions/permissions.ts";
import { archiveInput, leadCreate, leadUpdate } from "../schemas/records.ts";
import { checkCustomFields } from "../custom-fields/definitions.ts";
import type { Member } from "../workspaces/membership.ts";
import {
  archiveRow,
  asActor,
  assertUnchanged,
  assertVersion,
  auditCreated,
  owned,
  found,
  saveChanges,
  workspaceCountry,
} from "./shared.ts";

const { leads } = schema;
export type Lead = typeof leads.$inferSelect;

async function lockLead(tx: Transaction, actor: Member, id: string): Promise<Lead> {
  const [row] = await tx
    .select()
    .from(leads)
    .where(and(eq(leads.id, id), eq(leads.workspaceId, actor.workspaceId), notArchived(leads)))
    .for("update");
  return found(row, "lead");
}

export async function createLead(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.create");
  const data = leadCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    const values = {
      customFields: await checkCustomFields(tx, actor, "lead", data.customFields, null),
      firstName: data.firstName,
      lastName: data.lastName,
      companyName: data.companyName ?? null,
      title: data.title ?? null,
      ...emailFields(data.email),
      ...phoneFields(data.phone, data.phoneCountry, await workspaceCountry(tx, actor.workspaceId)),
      source: data.source ?? null,
      status: data.status ?? "new",
    };
    const [row] = await tx
      .insert(leads)
      .values({ ...owned(actor), ...values })
      .returning();
    const lead = found(row, "lead");
    await auditCreated(tx, actor, "lead", lead);
    return lead;
  });
}

export async function updateLead(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.update");
  const { id, version, expected, ...data } = leadUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockLead(tx, actor, id);
    assertVersion(before.version, version);
    await assertUnchanged(tx, "lead", before, expected);
    const patch: Partial<Lead> = {};
    for (const key of [
      "firstName",
      "lastName",
      "companyName",
      "title",
      "source",
      "status",
    ] as const) {
      if (data[key] !== undefined) Object.assign(patch, { [key]: data[key] });
    }
    if (data.email !== undefined) Object.assign(patch, emailFields(data.email));
    if (before.status === "converted") {
      throw new ValidationError("This lead was converted. Edit the contact it became instead.");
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
        "lead",
        data.customFields,
        before.customFields,
      );
    }
    return saveChanges(tx, actor, "lead", before, patch, (set) =>
      tx.update(leads).set(set).where(eq(leads.id, id)).returning(),
    );
  });
}

export async function archiveLead(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.archive");
  const { id, version } = archiveInput.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockLead(tx, actor, id);
    assertVersion(before.version, version);
    await archiveRow(tx, actor, "lead", before, (set) =>
      tx.update(leads).set(set).where(eq(leads.id, id)),
    );
  });
}

export async function getLead(db: Db, actor: Member, id: string) {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.workspaceId, actor.workspaceId), notArchived(leads)));
    return found(row, "lead");
  });
}

/** Newest first, with a simple search by name, company or email; the full list views (filters, paging) are task 2.4. */
export async function listLeads(
  db: Db,
  actor: Member,
  options: { search?: string; limit?: number } = {},
) {
  assertCan(actor, "records.read");
  const q = options.search ? `%${options.search}%` : undefined;
  return asActor(db, actor, (tx) =>
    tx
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.workspaceId, actor.workspaceId),
          notArchived(leads),
          q
            ? or(
                ilike(leads.firstName, q),
                ilike(leads.lastName, q),
                ilike(leads.companyName, q),
                ilike(leads.emailNormalized, q),
              )
            : undefined,
        ),
      )
      .orderBy(desc(leads.createdAt))
      .limit(Math.min(options.limit ?? 50, 200)),
  );
}
