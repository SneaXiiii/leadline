import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, ilike } from "drizzle-orm";
import { phoneFields } from "../normalize/record-fields.ts";
import { assertCan } from "../permissions/permissions.ts";
import { accountCreate, accountUpdate, archiveInput } from "../schemas/records.ts";
import { checkCustomFields } from "../custom-fields/definitions.ts";
import type { Member } from "../workspaces/membership.ts";
import {
  archiveRow,
  asActor,
  assertUnchanged,
  assertVersion,
  auditCreated,
  countryCode,
  owned,
  found,
  saveChanges,
  workspaceCountry,
} from "./shared.ts";

const { accounts } = schema;
export type Account = typeof accounts.$inferSelect;

async function lockAccount(tx: Transaction, actor: Member, id: string): Promise<Account> {
  const [row] = await tx
    .select()
    .from(accounts)
    .where(
      and(eq(accounts.id, id), eq(accounts.workspaceId, actor.workspaceId), notArchived(accounts)),
    )
    .for("update");
  return found(row, "company");
}

export async function createAccount(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.create");
  const data = accountCreate.parse(input);
  return asActor(db, actor, async (tx) => {
    const values = {
      customFields: await checkCustomFields(tx, actor, "account", data.customFields, null),
      name: data.name,
      domain: data.domain ?? null,
      website: data.website ?? null,
      industry: data.industry ?? null,
      city: data.city ?? null,
      country: countryCode(data.country, "country"),
      ...phoneFields(data.phone, data.phoneCountry, await workspaceCountry(tx, actor.workspaceId)),
    };
    const [row] = await tx
      .insert(accounts)
      .values({ ...owned(actor), ...values })
      .returning();
    const account = found(row, "company");
    await auditCreated(tx, actor, "account", account);
    return account;
  });
}

export async function updateAccount(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.update");
  const { id, version, expected, ...data } = accountUpdate.parse(input);
  return asActor(db, actor, async (tx) => {
    const before = await lockAccount(tx, actor, id);
    assertVersion(before.version, version);
    await assertUnchanged(tx, "account", before, expected);
    const patch: Partial<Account> = {};
    if (data.name !== undefined) patch.name = data.name;
    for (const key of ["domain", "website", "industry", "city"] as const) {
      if (data[key] !== undefined) patch[key] = data[key];
    }
    if (data.country !== undefined) patch.country = countryCode(data.country, "country");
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
        "account",
        data.customFields,
        before.customFields,
      );
    }
    return saveChanges(tx, actor, "account", before, patch, (set) =>
      tx.update(accounts).set(set).where(eq(accounts.id, id)).returning(),
    );
  });
}

export async function archiveAccount(db: Db, actor: Member, input: unknown) {
  assertCan(actor, "records.archive");
  const { id, version } = archiveInput.parse(input);
  await asActor(db, actor, async (tx) => {
    const before = await lockAccount(tx, actor, id);
    assertVersion(before.version, version);
    await archiveRow(tx, actor, "account", before, (set) =>
      tx.update(accounts).set(set).where(eq(accounts.id, id)),
    );
  });
}

export async function getAccount(db: Db, actor: Member, id: string) {
  assertCan(actor, "records.read");
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.id, id),
          eq(accounts.workspaceId, actor.workspaceId),
          notArchived(accounts),
        ),
      );
    return found(row, "company");
  });
}

/** A simple name search; the full list views (filters, paging) are task 2.4. */
export async function listAccounts(
  db: Db,
  actor: Member,
  options: { search?: string; limit?: number } = {},
) {
  assertCan(actor, "records.read");
  return asActor(db, actor, (tx) =>
    tx
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.workspaceId, actor.workspaceId),
          notArchived(accounts),
          options.search ? ilike(accounts.name, `%${options.search}%`) : undefined,
        ),
      )
      .orderBy(asc(accounts.name))
      .limit(Math.min(options.limit ?? 50, 200)),
  );
}
