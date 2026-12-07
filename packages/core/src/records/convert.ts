import { notArchived, schema, type Db, type Transaction } from "@leadline/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { recordAudit } from "../audit/record.ts";
import { checkCustomFields } from "../custom-fields/definitions.ts";
import { ConflictError, ValidationError } from "../errors.ts";
import { assertCan } from "../permissions/permissions.ts";
import { leadConvert, leadConvertPreview } from "../schemas/records.ts";
import type { Member } from "../workspaces/membership.ts";
import type { Lead } from "./leads.ts";
import { asActor, assertLinkable, assertVersion, auditCreated, created, found } from "./shared.ts";

const { accounts, contacts, deals, leads, pipelineStages, pipelines } = schema;

export interface ContactMatch {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** Which of the lead's details matched. */
  matchedOn: "email" | "phone";
}

export interface ConversionPreview {
  /** An existing contact the lead would link to, if any. */
  contact: ContactMatch | null;
  /** An existing company with the lead's company name, if any. */
  company: { id: string; name: string } | null;
  /** The lead's company name, which would become a new company if none matches. */
  companyName: string | null;
}

export interface ConversionResult {
  contactId: string;
  /** True when the lead linked to a contact that already existed. */
  linkedExistingContact: boolean;
  accountId: string | null;
  dealId: string | null;
}

const contactName = sql<string>`btrim(${contacts.firstName} || ' ' || ${contacts.lastName})`;

async function lockLead(tx: Transaction, actor: Member, id: string): Promise<Lead> {
  const [row] = await tx
    .select()
    .from(leads)
    .where(and(eq(leads.id, id), eq(leads.workspaceId, actor.workspaceId), notArchived(leads)))
    .for("update");
  return found(row, "lead");
}

/** The active contact with the lead's email, or else its phone; oldest first. */
async function matchContact(
  tx: Transaction,
  actor: Member,
  lead: Lead,
): Promise<ContactMatch | null> {
  const columns = {
    id: contacts.id,
    name: contactName,
    email: contacts.email,
    phone: contacts.phoneE164,
  };
  const inWorkspace = and(eq(contacts.workspaceId, actor.workspaceId), notArchived(contacts));
  if (lead.emailNormalized) {
    const [row] = await tx
      .select(columns)
      .from(contacts)
      .where(and(inWorkspace, eq(contacts.emailNormalized, lead.emailNormalized)))
      .orderBy(asc(contacts.createdAt))
      .limit(1);
    if (row) return { ...row, matchedOn: "email" };
  }
  if (lead.phoneE164) {
    const [row] = await tx
      .select(columns)
      .from(contacts)
      .where(and(inWorkspace, eq(contacts.phoneE164, lead.phoneE164)))
      .orderBy(asc(contacts.createdAt))
      .limit(1);
    if (row) return { ...row, matchedOn: "phone" };
  }
  return null;
}

/** The active company whose name matches the lead's, ignoring case and spacing. */
async function matchCompany(tx: Transaction, actor: Member, name: string | null) {
  if (!name?.trim()) return null;
  const [row] = await tx
    .select({ id: accounts.id, name: accounts.name })
    .from(accounts)
    .where(
      and(
        eq(accounts.workspaceId, actor.workspaceId),
        notArchived(accounts),
        sql`lower(btrim(${accounts.name})) = lower(btrim(${name}))`,
      ),
    )
    .orderBy(asc(accounts.createdAt))
    .limit(1);
  return row ?? null;
}

/** What converting this lead would do, for the conversion dialog. */
export async function previewLeadConversion(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<ConversionPreview> {
  assertCan(actor, "records.read");
  const { id } = leadConvertPreview.parse(input);
  return asActor(db, actor, async (tx) => {
    const [row] = await tx
      .select()
      .from(leads)
      .where(and(eq(leads.id, id), eq(leads.workspaceId, actor.workspaceId), notArchived(leads)));
    const lead = found(row, "lead");
    return {
      contact: await matchContact(tx, actor, lead),
      company: await matchCompany(tx, actor, lead.companyName),
      companyName: lead.companyName,
    };
  });
}

/**
 * Converts a lead into a contact (an existing one with the same email or phone, so there are no
 * duplicates, or a new one), a company (matched by name or created) and, if asked, a deal. The
 * lead is marked converted and links to all three. One transaction: all of it or none.
 */
export async function convertLead(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<ConversionResult> {
  assertCan(actor, "records.create");
  assertCan(actor, "records.update");
  const data = leadConvert.parse(input);
  return asActor(db, actor, async (tx) => {
    const lead = await lockLead(tx, actor, data.id);
    assertVersion(lead.version, data.version);
    if (lead.status === "converted") throw new ConflictError("This lead was already converted.");

    // The company: one chosen, one with the same name, or a new one from the lead.
    let accountId: string | null = null;
    if (data.accountId) {
      await assertLinkable(tx, accounts, data.accountId, "accountId", "company");
      accountId = data.accountId;
    } else if (lead.companyName?.trim()) {
      const existing = await matchCompany(tx, actor, lead.companyName);
      if (existing) {
        accountId = existing.id;
      } else {
        const [row] = await tx
          .insert(accounts)
          .values({
            ...created(actor),
            // What a lead becomes stays with the lead's owner (task 5.1).
            ownerId: lead.ownerId ?? actor.userId,
            name: lead.companyName.trim(),
            customFields: await checkCustomFields(tx, actor, "account", {}, null),
          })
          .returning();
        const account = found(row, "company");
        await auditCreated(tx, actor, "account", account);
        accountId = account.id;
      }
    }

    // The contact: one chosen, a match on email or phone, or a new one from the lead.
    let contactId: string;
    let linkedExistingContact = false;
    const match = data.contactId || data.newContact ? null : await matchContact(tx, actor, lead);
    if (data.contactId) {
      await assertLinkable(tx, contacts, data.contactId, "contactId", "contact");
    }
    const existingId = data.contactId ?? match?.id;
    if (existingId) {
      linkedExistingContact = true;
      contactId = existingId;
      const [contact] = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.id, existingId))
        .for("update");
      const before = found(contact, "contact");
      // A known contact moves on from "lead", and gets the company if they had none.
      const patch: Partial<typeof contacts.$inferInsert> = {};
      if (before.lifecycleStage === "lead") patch.lifecycleStage = "prospect";
      if (!before.accountId && accountId) patch.accountId = accountId;
      if (Object.keys(patch).length) {
        await tx
          .update(contacts)
          .set({ ...patch, updatedBy: actor.userId, version: before.version + 1 })
          .where(eq(contacts.id, existingId));
        await recordAudit(tx, {
          workspaceId: actor.workspaceId,
          actorId: actor.userId,
          action: "contact.updated",
          entityType: "contact",
          entityId: existingId,
          oldValues: Object.fromEntries(
            Object.keys(patch).map((k) => [k, before[k as keyof typeof before] ?? null]),
          ),
          newValues: patch,
        });
      }
    } else {
      if (!lead.firstName.trim() && !lead.lastName.trim()) {
        throw new ValidationError("Add the person's name to the lead before converting it.");
      }
      const [row] = await tx
        .insert(contacts)
        .values({
          ...created(actor),
          // What a lead becomes stays with the lead's owner (task 5.1).
          ownerId: lead.ownerId ?? actor.userId,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          emailNormalized: lead.emailNormalized,
          phoneRaw: lead.phoneRaw,
          phoneE164: lead.phoneE164,
          phoneCountry: lead.phoneCountry,
          phoneInvalid: lead.phoneInvalid,
          title: lead.title,
          accountId,
          lifecycleStage: "prospect",
          customFields: await checkCustomFields(tx, actor, "contact", {}, null),
        })
        .returning();
      const contact = found(row, "contact");
      await auditCreated(tx, actor, "contact", contact);
      contactId = contact.id;
    }

    // An optional deal, in the first stage of the first pipeline.
    let dealId: string | null = null;
    if (data.deal) {
      const [stage] = await tx
        .select({ id: pipelineStages.id, pipelineId: pipelineStages.pipelineId })
        .from(pipelineStages)
        .innerJoin(pipelines, eq(pipelines.id, pipelineStages.pipelineId))
        .where(
          and(
            eq(pipelines.workspaceId, actor.workspaceId),
            notArchived(pipelines),
            notArchived(pipelineStages),
          ),
        )
        .orderBy(asc(pipelines.position), asc(pipelineStages.position))
        .limit(1);
      if (!stage) throw new ValidationError("Set up a deal pipeline first.");
      const [row] = await tx
        .insert(deals)
        .values({
          ...created(actor),
          // What a lead becomes stays with the lead's owner (task 5.1).
          ownerId: lead.ownerId ?? actor.userId,
          name: data.deal.name,
          amountMinor: data.deal.amountMinor ?? null,
          accountId,
          contactId,
          pipelineId: stage.pipelineId,
          stageId: stage.id,
          customFields: await checkCustomFields(tx, actor, "deal", {}, null),
        })
        .returning();
      const deal = found(row, "deal");
      await auditCreated(tx, actor, "deal", deal);
      dealId = deal.id;
    }

    const convertedAt = new Date();
    await tx
      .update(leads)
      .set({
        status: "converted",
        convertedAt,
        convertedContactId: contactId,
        convertedAccountId: accountId,
        convertedDealId: dealId,
        updatedBy: actor.userId,
        version: lead.version + 1,
      })
      .where(eq(leads.id, lead.id));
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      action: "lead.converted",
      entityType: "lead",
      entityId: lead.id,
      oldValues: { status: lead.status },
      newValues: {
        status: "converted",
        convertedAt: convertedAt.toISOString(),
        convertedContactId: contactId,
        convertedAccountId: accountId,
        convertedDealId: dealId,
        linkedExistingContact,
      },
    });
    return { contactId, linkedExistingContact, accountId, dealId };
  });
}
