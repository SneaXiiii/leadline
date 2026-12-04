import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { fieldDefinitionsFor, type FieldDefinitionView } from "../custom-fields/definitions.ts";
import { assertCan } from "../permissions/permissions.ts";
import type { ListType } from "../schemas/lists.ts";
import { recordRef } from "../schemas/records.ts";
import type { Member } from "../workspaces/membership.ts";
import type { Account } from "./accounts.ts";
import type { Case } from "./cases.ts";
import type { Contact } from "./contacts.ts";
import type { Deal } from "./deals.ts";
import type { Lead } from "./leads.ts";
import { asActor, found } from "./shared.ts";

const {
  accounts,
  casePriorities,
  caseStatuses,
  cases,
  contacts,
  deals,
  leads,
  pipelines,
  pipelineStages,
} = schema;

/** How many related records a detail page shows per kind; `total` says how many there are. */
export const RELATED_LIMIT = 50;

/** A link to another record. */
export interface RecordRef {
  id: string;
  name: string;
  /** A contact's own timezone, for callbacks; null when they have none. */
  timezone?: string | null;
}

export interface Related<T> {
  rows: T[];
  total: number;
}

export interface DealSummary {
  id: string;
  name: string;
  stage: string;
  stageKind: "open" | "won" | "lost";
  amountMinor: number | null;
  currency: string;
  expectedCloseDate: string | null;
}

export interface CaseSummary {
  id: string;
  subject: string;
  status: string;
  statusKind: "open" | "closed";
  priority: string;
  createdAt: Date;
}

export interface ContactSummary {
  id: string;
  name: string;
  email: string | null;
  title: string | null;
}

export interface LeadSummary {
  id: string;
  name: string;
  convertedAt: Date | null;
}

type DetailByType =
  | {
      type: "contact";
      record: Contact;
      company: RecordRef | null;
      deals: Related<DealSummary>;
      cases: Related<CaseSummary>;
      /** Leads that were converted into this contact. */
      leads: LeadSummary[];
    }
  | {
      type: "account";
      record: Account;
      contacts: Related<ContactSummary>;
      deals: Related<DealSummary>;
      cases: Related<CaseSummary>;
    }
  | {
      type: "lead";
      record: Lead;
      contact: RecordRef | null;
      company: RecordRef | null;
      deal: RecordRef | null;
    }
  | {
      type: "deal";
      record: Deal;
      pipeline: string;
      stage: string;
      stageKind: "open" | "won" | "lost";
      company: RecordRef | null;
      contact: RecordRef | null;
    }
  | {
      type: "case";
      record: Case;
      status: string;
      statusKind: "open" | "closed";
      priority: string;
      company: RecordRef | null;
      contact: RecordRef | null;
    };

/** A record's detail plus its type's custom fields, to show its custom values. */
export type RecordDetail = DetailByType & { fields: FieldDefinitionView[] };

const contactName = sql<string>`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`;
const leadName = sql<string>`coalesce(nullif(btrim(${leads.firstName} || ' ' || ${leads.lastName}), ''), ${leads.companyName}, '')`;

/** The active (not archived) record with this id in the actor's workspace, or NotFound. */
async function one<T>(
  tx: Transaction,
  actor: Member,
  table: typeof contacts | typeof accounts | typeof leads | typeof deals | typeof cases,
  id: string,
  what: string,
): Promise<T> {
  const [row] = await tx
    .select()
    .from(table)
    .where(and(eq(table.id, id), eq(table.workspaceId, actor.workspaceId), notArchived(table)));
  return found(row as T | undefined, what);
}

async function companyRef(tx: Transaction, id: string | null): Promise<RecordRef | null> {
  if (!id) return null;
  const [row] = await tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(and(eq(accounts.id, id), notArchived(accounts)));
  return row ?? null;
}

async function contactRef(tx: Transaction, id: string | null): Promise<RecordRef | null> {
  if (!id) return null;
  const [row] = await tx
    .select({ id: contacts.id, name: contactName, timezone: contacts.timezone })
    .from(contacts)
    .where(and(eq(contacts.id, id), notArchived(contacts)));
  return row ?? null;
}

async function dealRef(tx: Transaction, id: string | null): Promise<RecordRef | null> {
  if (!id) return null;
  const [row] = await tx
    .select({ id: deals.id, name: deals.name })
    .from(deals)
    .where(and(eq(deals.id, id), notArchived(deals)));
  return row ?? null;
}

/** The first RELATED_LIMIT rows, and how many there are in all. */
async function related<T>(rows: Promise<T[]>, count: () => Promise<number>): Promise<Related<T>> {
  const page = await rows;
  return { rows: page, total: page.length < RELATED_LIMIT ? page.length : await count() };
}

function relatedDeals(tx: Transaction, actor: Member, link: SQL): Promise<Related<DealSummary>> {
  const where = and(eq(deals.workspaceId, actor.workspaceId), notArchived(deals), link);
  return related(
    tx
      .select({
        id: deals.id,
        name: deals.name,
        stage: pipelineStages.name,
        stageKind: pipelineStages.kind,
        amountMinor: deals.amountMinor,
        currency: deals.currency,
        expectedCloseDate: deals.expectedCloseDate,
      })
      .from(deals)
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .where(where)
      .orderBy(desc(deals.createdAt), desc(deals.id))
      .limit(RELATED_LIMIT),
    () => tx.$count(deals, where),
  );
}

function relatedCases(tx: Transaction, actor: Member, link: SQL): Promise<Related<CaseSummary>> {
  const where = and(eq(cases.workspaceId, actor.workspaceId), notArchived(cases), link);
  return related(
    tx
      .select({
        id: cases.id,
        subject: cases.subject,
        status: caseStatuses.name,
        statusKind: caseStatuses.kind,
        priority: casePriorities.name,
        createdAt: cases.createdAt,
      })
      .from(cases)
      .innerJoin(caseStatuses, eq(caseStatuses.id, cases.statusId))
      .innerJoin(casePriorities, eq(casePriorities.id, cases.priorityId))
      .where(where)
      .orderBy(desc(cases.createdAt), desc(cases.id))
      .limit(RELATED_LIMIT),
    () => tx.$count(cases, where),
  );
}

function relatedContacts(
  tx: Transaction,
  actor: Member,
  link: SQL,
): Promise<Related<ContactSummary>> {
  const where = and(eq(contacts.workspaceId, actor.workspaceId), notArchived(contacts), link);
  return related(
    tx
      .select({
        id: contacts.id,
        name: contactName,
        email: contacts.email,
        title: contacts.title,
      })
      .from(contacts)
      .where(where)
      .orderBy(contactName, contacts.id)
      .limit(RELATED_LIMIT),
    () => tx.$count(contacts, where),
  );
}

/**
 * One record with what it's linked to, for its detail page: a contact's company, deals, cases
 * and source leads; a company's contacts, deals and cases; a deal's or case's company and
 * contact; a lead's converted records. Archived records are left out.
 */
export async function getRecordDetail(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<RecordDetail> {
  assertCan(actor, "records.read");
  const { type, id } = recordRef.parse(input);
  return asActor(db, actor, async (tx): Promise<RecordDetail> => {
    const detail = await detailOf(tx, actor, type, id);
    return { ...detail, fields: await fieldDefinitionsFor(tx, actor.workspaceId, type) };
  });
}

async function detailOf(
  tx: Transaction,
  actor: Member,
  type: ListType,
  id: string,
): Promise<DetailByType> {
  switch (type) {
    case "contact": {
      const record = await one<Contact>(tx, actor, contacts, id, "contact");
      return {
        type,
        record,
        company: await companyRef(tx, record.accountId),
        deals: await relatedDeals(tx, actor, eq(deals.contactId, id)),
        cases: await relatedCases(tx, actor, eq(cases.contactId, id)),
        leads: await tx
          .select({ id: leads.id, name: leadName, convertedAt: leads.convertedAt })
          .from(leads)
          .where(
            and(
              eq(leads.workspaceId, actor.workspaceId),
              eq(leads.convertedContactId, id),
              notArchived(leads),
            ),
          )
          .orderBy(desc(leads.convertedAt)),
      };
    }
    case "account": {
      const record = await one<Account>(tx, actor, accounts, id, "company");
      return {
        type,
        record,
        contacts: await relatedContacts(tx, actor, eq(contacts.accountId, id)),
        deals: await relatedDeals(tx, actor, eq(deals.accountId, id)),
        cases: await relatedCases(tx, actor, eq(cases.accountId, id)),
      };
    }
    case "lead": {
      const record = await one<Lead>(tx, actor, leads, id, "lead");
      return {
        type,
        record,
        contact: await contactRef(tx, record.convertedContactId),
        company: await companyRef(tx, record.convertedAccountId),
        deal: await dealRef(tx, record.convertedDealId),
      };
    }
    case "deal": {
      const record = await one<Deal>(tx, actor, deals, id, "deal");
      const [stage] = await tx
        .select({
          pipeline: pipelines.name,
          stage: pipelineStages.name,
          kind: pipelineStages.kind,
        })
        .from(pipelineStages)
        .innerJoin(pipelines, eq(pipelines.id, pipelineStages.pipelineId))
        .where(eq(pipelineStages.id, record.stageId));
      const { pipeline, stage: stageName, kind } = found(stage, "deal stage");
      return {
        type,
        record,
        pipeline,
        stage: stageName,
        stageKind: kind,
        company: await companyRef(tx, record.accountId),
        contact: await contactRef(tx, record.contactId),
      };
    }
    case "case": {
      const record = await one<Case>(tx, actor, cases, id, "case");
      const [labels] = await tx
        .select({
          status: caseStatuses.name,
          kind: caseStatuses.kind,
          priority: casePriorities.name,
        })
        .from(caseStatuses)
        .innerJoin(casePriorities, eq(casePriorities.id, record.priorityId))
        .where(eq(caseStatuses.id, record.statusId));
      const { status, kind, priority } = found(labels, "case status");
      return {
        type,
        record,
        status,
        statusKind: kind,
        priority,
        company: await companyRef(tx, record.accountId),
        contact: await contactRef(tx, record.contactId),
      };
    }
  }
}
