import type { Db } from "@leadline/db";
import { recordCreate, recordUpdate } from "../schemas/records.ts";
import type { ListType } from "../schemas/lists.ts";
import type { Member } from "../workspaces/membership.ts";
import { createAccount, updateAccount } from "./accounts.ts";
import { createCase, updateCase } from "./cases.ts";
import { createContact, updateContact } from "./contacts.ts";
import { createDeal, updateDeal } from "./deals.ts";
import { createLead, updateLead } from "./leads.ts";

/** What a form needs back after a save: where the record is and what to call it. */
export interface SavedRecord {
  type: ListType;
  id: string;
  name: string;
  version: number;
  /** A contact's company, so follow-up records (a deal, a case) can be linked to both. */
  accountId: string | null;
}

const personName = (r: { firstName: string; lastName: string }) =>
  `${r.firstName} ${r.lastName}`.trim();

const WRITERS = {
  contact: {
    create: createContact,
    update: updateContact,
    name: personName,
    accountId: (r: { accountId: string | null }) => r.accountId,
  },
  account: {
    create: createAccount,
    update: updateAccount,
    name: (r: { name: string }) => r.name,
    accountId: (r: { id: string }) => r.id,
  },
  lead: {
    create: createLead,
    update: updateLead,
    name: (r: { firstName: string; lastName: string; companyName: string | null }) =>
      personName(r) || (r.companyName ?? ""),
    accountId: () => null,
  },
  deal: {
    create: createDeal,
    update: updateDeal,
    name: (r: { name: string }) => r.name,
    accountId: (r: { accountId: string | null }) => r.accountId,
  },
  case: {
    create: createCase,
    update: updateCase,
    name: (r: { subject: string }) => r.subject,
    accountId: (r: { accountId: string | null }) => r.accountId,
  },
} as const;

type Row = { id: string; version: number } & Record<string, unknown>;

function summary(type: ListType, row: Row): SavedRecord {
  const writer = WRITERS[type] as unknown as {
    name: (r: Row) => string;
    accountId: (r: Row) => string | null;
  };
  return {
    type,
    id: row.id,
    name: writer.name(row),
    version: row.version,
    accountId: writer.accountId(row),
  };
}

/** Creates a record of the given type with that type's service (which checks and audits it). */
export async function createRecord(db: Db, actor: Member, input: unknown): Promise<SavedRecord> {
  const { type, data } = recordCreate.parse(input);
  const row = (await WRITERS[type].create(db, actor, data)) as Row;
  return summary(type, row);
}

/** Updates a record of the given type with that type's service. */
export async function updateRecord(db: Db, actor: Member, input: unknown): Promise<SavedRecord> {
  const { type, data } = recordUpdate.parse(input);
  const row = (await WRITERS[type].update(db, actor, data)) as Row;
  return summary(type, row);
}
