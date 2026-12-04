import { schema, type Db } from "@leadline/db";
import { sql } from "drizzle-orm";
import { assertCan } from "../permissions/permissions.ts";
import { asActor } from "../records/shared.ts";
import type { ListType } from "../schemas/lists.ts";
import { MATCH_END, MATCH_START, searchQuery } from "../schemas/search.ts";
import type { InteractionTypeName } from "../schemas/timeline.ts";
import type { Member } from "../workspaces/membership.ts";

const { accounts, contacts, interactions, leads, transcripts } = schema;

export interface RecordHit {
  type: ListType;
  id: string;
  name: string;
  /** A second line: email, company, city. */
  detail: string | null;
}

export interface TextHit {
  /** The timeline entry the words were found in (a note, call, email…, or a call's transcript). */
  interactionId: string;
  type: InteractionTypeName;
  occurredAt: Date;
  /** Where it was found, with the matching words between MATCH_START and MATCH_END. */
  snippet: string;
  /** The record it's filed under, most specific first: contact, lead, company, deal, case. */
  record: { type: ListType; id: string; name: string } | null;
}

export interface SearchResults {
  contacts: RecordHit[];
  companies: RecordHit[];
  leads: RecordHit[];
  activities: TextHit[];
  transcripts: TextHit[];
}

const headline = (column: unknown, query: unknown) =>
  sql<string>`ts_headline('simple', ${column}, ${query},
    ${`StartSel=${MATCH_START}, StopSel=${MATCH_END}, MaxWords=24, MinWords=8, MaxFragments=2, FragmentDelimiter=" … "`})`;

/** The record an entry is filed under, as (type, id, name) columns. */
const filedUnder = sql`
  case
    when i.contact_id is not null then 'contact'
    when i.lead_id is not null then 'lead'
    when i.account_id is not null then 'account'
    when i.deal_id is not null then 'deal'
    else 'case' end as record_type,
  coalesce(i.contact_id, i.lead_id, i.account_id, i.deal_id, i.case_id) as record_id,
  coalesce(
    nullif(btrim(c.first_name || ' ' || c.last_name), ''),
    nullif(btrim(l.first_name || ' ' || l.last_name), ''), l.company_name,
    a.name, d.name, k.subject, '') as record_name`;

const filedUnderJoins = sql`
  left join ${contacts} c on c.id = i.contact_id
  left join ${leads} l on l.id = i.lead_id
  left join ${accounts} a on a.id = i.account_id
  left join public.deals d on d.id = i.deal_id
  left join public.cases k on k.id = i.case_id`;

/** Leaves out entries whose record (the one the hit links to) has been archived. */
const filedUnderLive = sql`(case
    when i.contact_id is not null then c.archived_at
    when i.lead_id is not null then l.archived_at
    when i.account_id is not null then a.archived_at
    when i.deal_id is not null then d.archived_at
    else k.archived_at end) is null`;

interface TextRow extends Record<string, unknown> {
  interaction_id: string;
  type: InteractionTypeName;
  occurred_at: string | Date;
  snippet: string;
  record_type: ListType;
  record_id: string | null;
  record_name: string;
}

const toTextHit = (r: TextRow): TextHit => ({
  interactionId: r.interaction_id,
  type: r.type,
  occurredAt: new Date(r.occurred_at),
  snippet: r.snippet,
  record: r.record_id ? { type: r.record_type, id: r.record_id, name: r.record_name } : null,
});

/**
 * Searches contacts, companies and leads by name (and contacts by email), allowing small typos,
 * and the timeline and call transcripts by their words. Only the actor's workspace is searched;
 * archived records, and entries filed under them, are left out.
 */
export async function searchEverything(
  db: Db,
  actor: Member,
  input: unknown,
): Promise<SearchResults> {
  assertCan(actor, "records.read");
  const { q, limit = 10 } = searchQuery.parse(input);
  const needle = q.toLowerCase();
  const like = `%${needle.replace(/[\\%_]/g, "\\$&")}%`;
  const ws = actor.workspaceId;
  return asActor(db, actor, async (tx) => {
    const contactName = sql`lower(${contacts.firstName} || ' ' || ${contacts.lastName})`;
    const contactRows = await tx.execute<{ id: string; name: string; detail: string | null }>(sql`
      select ${contacts.id} as id,
             btrim(${contacts.firstName} || ' ' || ${contacts.lastName}) as name,
             coalesce(${contacts.email}, ${accounts.name}) as detail
      from ${contacts} left join ${accounts} on ${accounts.id} = ${contacts.accountId}
      where ${contacts.workspaceId} = ${ws} and ${contacts.archivedAt} is null
        and (${contactName} like ${like}
             or ${contactName} operator(extensions.%) ${needle}
             or ${contacts.emailNormalized} like ${like})
      order by (${contactName} like ${like}) desc,
               extensions.similarity(${contactName}, ${needle}) desc, ${contacts.id}
      limit ${limit}`);

    const accountName = sql`lower(${accounts.name})`;
    const accountRows = await tx.execute<{ id: string; name: string; detail: string | null }>(sql`
      select ${accounts.id} as id, ${accounts.name} as name,
             nullif(concat_ws(', ', ${accounts.industry}, ${accounts.city}), '') as detail
      from ${accounts}
      where ${accounts.workspaceId} = ${ws} and ${accounts.archivedAt} is null
        and (${accountName} like ${like} or ${accountName} operator(extensions.%) ${needle})
      order by (${accountName} like ${like}) desc,
               extensions.similarity(${accountName}, ${needle}) desc, ${accounts.id}
      limit ${limit}`);

    const leadName = sql`lower(${leads.firstName} || ' ' || ${leads.lastName} || ' ' || coalesce(${leads.companyName}, ''))`;
    const leadRows = await tx.execute<{ id: string; name: string; detail: string | null }>(sql`
      select ${leads.id} as id,
             coalesce(nullif(btrim(${leads.firstName} || ' ' || ${leads.lastName}), ''), ${leads.companyName}, '') as name,
             coalesce(${leads.companyName}, ${leads.email}) as detail
      from ${leads}
      where ${leads.workspaceId} = ${ws} and ${leads.archivedAt} is null
        and (${leadName} like ${like} or ${leadName} operator(extensions.%) ${needle})
      order by (${leadName} like ${like}) desc,
               extensions.similarity(${leadName}, ${needle}) desc, ${leads.id}
      limit ${limit}`);

    const words = sql`websearch_to_tsquery('simple', ${q})`;
    const activityRows = await tx.execute<TextRow>(sql`
      select i.id as interaction_id, i.type, i.occurred_at,
             ${headline(sql`coalesce(i.subject, '') || ' ' || i.body`, words)} as snippet,
             ${filedUnder}
      from ${interactions} i ${filedUnderJoins}
      where i.workspace_id = ${ws} and i.search_vector @@ ${words} and ${filedUnderLive}
      order by ts_rank(i.search_vector, ${words}) desc, i.occurred_at desc
      limit ${limit}`);

    const transcriptRows = await tx.execute<TextRow>(sql`
      select i.id as interaction_id, i.type, i.occurred_at,
             ${headline(sql`t.text`, words)} as snippet,
             ${filedUnder}
      from ${transcripts} t
      join ${interactions} i on i.id = t.interaction_id and i.occurred_at = t.interaction_occurred_at
      ${filedUnderJoins}
      where t.workspace_id = ${ws} and t.search_vector @@ ${words} and ${filedUnderLive}
      order by ts_rank(t.search_vector, ${words}) desc, i.occurred_at desc
      limit ${limit}`);

    const hit = (type: ListType) => (r: { id: string; name: string; detail: string | null }) => ({
      type,
      id: r.id,
      name: r.name,
      detail: r.detail,
    });
    return {
      contacts: contactRows.map(hit("contact")),
      companies: accountRows.map(hit("account")),
      leads: leadRows.map(hit("lead")),
      activities: activityRows.map(toTextHit),
      transcripts: transcriptRows.map(toTextHit),
    };
  });
}
