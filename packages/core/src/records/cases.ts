import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, desc, eq, ilike } from "drizzle-orm";
import { ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { archiveInput, caseCreate, caseUpdate } from "../schemas/records.ts";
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
} from "./shared.ts";

const { accounts, casePriorities, caseStatuses, cases, contacts } = schema;
export type Case = typeof cases.$inferSelect;

async function lockCase(tx: Transaction, actor: Member, id: string): Promise<Case> {
  const [row] = await tx
    .select()
    .from(cases)
    .where(and(eq(cases.id, id), eq(cases.workspaceId, actor.workspaceId), notArchived(cases)))
    .for("update");
  return found(row, "case");
}

const settingMissing = (path: string, what: string) =>
  new ValidationError("Some fields need fixing.", [
    { path, message: `Choose a ${what}. An admin can add one in Settings.` },
  ]);

/** The status asked for, or the first open one; and whether it closes the case. */
async function resolveStatus(tx: Transaction, actor: Member, statusId?: string) {
  const [status] = await tx
    .select({ id: caseStatuses.id, kind: caseStatuses.kind })
    .from(caseStatuses)
    .where(
      and(
        eq(caseStatuses.workspaceId, actor.workspaceId),
        notArchived(caseStatuses),
        statusId ? eq(caseStatuses.id, statusId) : eq(caseStatuses.kind, "open"),
      ),
    )
    .orderBy(asc(caseStatuses.position))
    .limit(1);
  if (!status) throw settingMissing("statusId", "status");
  return status;
}

/** The priority asked for, or "Normal" if there is one, or the first. */
async function resolvePriority(tx: Transaction, actor: Member, priorityId?: string) {
  const rows = await tx
    .select({ id: casePriorities.id, name: casePriorities.name })
    .from(casePriorities)
    .where(
      and(
        eq(casePriorities.workspaceId, actor.workspaceId),
        notArchived(casePriorities),
        priorityId ? eq(casePriorities.id, priorityId) : undefined,
      ),
    )
    .orderBy(asc(casePriorities.position));
  const priority = rows.find((p) => p.name === "Normal") ?? rows[0];
  if (!priority) throw settingMissing("priorityId", "priority");
  return priority.id;
}

export async function createCase(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.create");
  const data = caseCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    await assertLinkable(tx, contacts, data.contactId, "contactId", "contact");
    await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
    const status = await resolveStatus(tx, actor, data.statusId);
    const values = {
      customFields: await checkCustomFields(tx, actor, "case", data.customFields, null),
      subject: data.subject,
      description: data.description,
      contactId: data.contactId ?? null,
      accountId: data.accountId ?? null,
      statusId: status.id,
      priorityId: await resolvePriority(tx, actor, data.priorityId),
      closedAt: status.kind === "closed" ? new Date() : null,
    };
    const [row] = await tx
      .insert(cases)
      .values({ ...owned(actor), ...values })
      .returning();
    const record = found(row, "case");
    await auditCreated(tx, actor, "case", record);
    return record;
  });
}

export async function updateCase(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.update");
  const { id, version, expected, ...data } = caseUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockCase(tx, actor, id);
    assertVersion(before.version, version);
    await assertUnchanged(tx, "case", before, expected);
    const patch: Partial<Case> = {};
    if (data.subject !== undefined) patch.subject = data.subject;
    if (data.description !== undefined) patch.description = data.description;
    if (data.contactId !== undefined) {
      await assertLinkable(tx, contacts, data.contactId, "contactId", "contact");
      patch.contactId = data.contactId;
    }
    if (data.accountId !== undefined) {
      await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
      patch.accountId = data.accountId;
    }
    if (data.statusId !== undefined && data.statusId !== before.statusId) {
      const status = await resolveStatus(tx, actor, data.statusId);
      patch.statusId = status.id;
      patch.closedAt = status.kind === "closed" ? new Date() : null;
    }
    if (data.priorityId !== undefined) {
      patch.priorityId = await resolvePriority(tx, actor, data.priorityId);
    }
    if (data.customFields !== undefined) {
      patch.customFields = await checkCustomFields(
        tx,
        actor,
        "case",
        data.customFields,
        before.customFields,
      );
    }
    return saveChanges(tx, actor, "case", before, patch, (set) =>
      tx.update(cases).set(set).where(eq(cases.id, id)).returning(),
    );
  });
}

export async function archiveCase(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.archive");
  const { id, version } = archiveInput.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockCase(tx, actor, id);
    assertVersion(before.version, version);
    await archiveRow(tx, actor, "case", before, (set) =>
      tx.update(cases).set(set).where(eq(cases.id, id)),
    );
  });
}

export async function getCase(db: Db, actor: Member, id: string) {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(cases)
      .where(and(eq(cases.id, id), eq(cases.workspaceId, actor.workspaceId), notArchived(cases)));
    return found(row, "case");
  });
}

export async function listCases(
  db: Db,
  actor: Member,
  options: { search?: string; limit?: number } = {},
) {
  assertCan(actor, "records.read");
  return asActor(db, actor, (tx) =>
    tx
      .select()
      .from(cases)
      .where(
        and(
          eq(cases.workspaceId, actor.workspaceId),
          notArchived(cases),
          options.search ? ilike(cases.subject, `%${options.search}%`) : undefined,
        ),
      )
      .orderBy(desc(cases.createdAt))
      .limit(Math.min(options.limit ?? 50, 200)),
  );
}
