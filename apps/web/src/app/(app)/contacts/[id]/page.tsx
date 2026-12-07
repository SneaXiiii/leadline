import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import { EditRecord } from "@/components/record-form/edit-record.tsx";
import { formDefaults } from "@/components/record-form/fields.ts";
import { AddRelatedButton } from "@/components/record-form/quick-add.tsx";
import {
  customFacts,
  lastContacted,
  DetailPage,
  Facts,
  Phone,
  RecordLink,
  RelatedCases,
  RelatedDeals,
  RelatedList,
  Section,
} from "@/components/record-detail/parts.tsx";
import { formatDate, labelOf } from "@/lib/format.ts";
import { Timeline } from "@/components/timeline/timeline.tsx";
import { HistorySection } from "@/components/history/history-section.tsx";
import { TasksSection } from "@/components/tasks/tasks-section.tsx";
import { requireMember } from "@/lib/session.ts";

const nameOf = (c: { firstName: string; lastName: string }) =>
  `${c.firstName} ${c.lastName}`.trim();

export async function generateMetadata({ params }: PageProps<"/contacts/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("contact", (await params).id);
  return { title: `${nameOf(record)} · Contacts · Leadline` };
}

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const member = await requireMember();
  const { record, company, deals, cases, leads, fields } = await loadDetail(
    "contact",
    (await params).id,
  );
  const subtitle = [record.title, company?.name].filter(Boolean).join(" at ");
  const name = nameOf(record);
  // New deals and cases from here are linked to this contact and their company.
  const links = {
    values: { contactId: record.id, ...(company ? { accountId: company.id } : {}) },
    labels: { contactId: name, ...(company ? { accountId: company.name } : {}) },
  };
  return (
    <DetailPage
      type="contact"
      id={record.id}
      title={name}
      subtitle={subtitle}
      actions={
        <EditRecord
          type="contact"
          record={record}
          name={name}
          defaults={formDefaults("contact", record)}
          labels={{ accountId: company?.name ?? "" }}
        />
      }
    >
      <Section title="Details">
        <Facts
          items={[
            ["Email", record.email],
            [
              "Phone",
              <Phone
                key="phone"
                raw={record.phoneRaw}
                e164={record.phoneE164}
                invalid={record.phoneInvalid}
              />,
            ],
            ["Title", record.title],
            ["Company", <RecordLink key="company" type="account" to={company} />],
            ["Lifecycle stage", labelOf(record.lifecycleStage)],
            ["Last contacted", lastContacted(record.lastContactedAt, record.lastInteractionType)],
            ["Added", formatDate(record.createdAt)],
            ["Updated", formatDate(record.updatedAt)],
            ...customFacts(fields, record.customFields),
          ]}
        />
      </Section>
      <div className="grid gap-6">
        <Timeline record={{ type: "contact", id: record.id }} />
        <TasksSection
          record={{ type: "contact", id: record.id }}
          zone={record.timezone ?? member.workspaceTimezone}
          canCallback={true}
        />
        <RelatedDeals
          deals={deals}
          action={
            <AddRelatedButton type="deal" prefill={links}>
              Add a deal
            </AddRelatedButton>
          }
        />
        <RelatedCases
          cases={cases}
          action={
            <AddRelatedButton type="case" prefill={links}>
              Add a case
            </AddRelatedButton>
          }
        />
        {leads.length ? (
          <Section title="Came from leads" count={leads.length}>
            <RelatedList
              type="lead"
              total={leads.length}
              empty=""
              items={leads.map((lead) => ({
                id: lead.id,
                label: lead.name,
                meta: [lead.convertedAt ? `converted ${formatDate(lead.convertedAt)}` : ""],
              }))}
            />
          </Section>
        ) : null}
        <HistorySection record={{ type: "contact", id: record.id }} />
      </div>
    </DetailPage>
  );
}
