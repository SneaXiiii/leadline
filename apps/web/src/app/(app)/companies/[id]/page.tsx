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
  RelatedCases,
  RelatedDeals,
  RelatedList,
  Section,
} from "@/components/record-detail/parts.tsx";
import { countryName, formatDate } from "@/lib/format.ts";
import { Timeline } from "@/components/timeline/timeline.tsx";
import { HistorySection } from "@/components/history/history-section.tsx";
import { TasksSection } from "@/components/tasks/tasks-section.tsx";
import { requireMember } from "@/lib/session.ts";

export async function generateMetadata({
  params,
}: PageProps<"/companies/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("account", (await params).id);
  return { title: `${record.name} · Companies · Leadline` };
}

export default async function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  const member = await requireMember();
  const { record, contacts, deals, cases, fields } = await loadDetail("account", (await params).id);
  const subtitle = [record.industry, record.city, countryName(record.country)]
    .filter(Boolean)
    .join(" · ");
  const links = { values: { accountId: record.id }, labels: { accountId: record.name } };
  return (
    <DetailPage
      type="account"
      id={record.id}
      title={record.name}
      subtitle={subtitle}
      actions={
        <EditRecord
          type="account"
          record={record}
          name={record.name}
          defaults={formDefaults("account", record)}
          labels={{}}
        />
      }
    >
      <Section title="Details">
        <Facts
          items={[
            ["Domain", record.domain],
            ["Website", record.website],
            ["Industry", record.industry],
            ["City", record.city],
            ["Country", countryName(record.country)],
            [
              "Phone",
              <Phone
                key="phone"
                raw={record.phoneRaw}
                e164={record.phoneE164}
                invalid={record.phoneInvalid}
              />,
            ],
            ["Last contacted", lastContacted(record.lastContactedAt, record.lastInteractionType)],
            ["Added", formatDate(record.createdAt)],
            ...customFacts(fields, record.customFields),
          ]}
        />
      </Section>
      <div className="grid gap-6">
        <Timeline record={{ type: "account", id: record.id }} />
        <TasksSection
          record={{ type: "account", id: record.id }}
          zone={member.workspaceTimezone}
          canCallback={false}
        />
        <Section
          title="Contacts"
          count={contacts.total}
          action={
            <AddRelatedButton type="contact" prefill={links}>
              Add a contact
            </AddRelatedButton>
          }
        >
          <RelatedList
            type="contact"
            total={contacts.total}
            empty="No contacts at this company yet."
            items={contacts.rows.map((c) => ({
              id: c.id,
              label: c.name,
              meta: [c.title ?? "", c.email ?? ""],
            }))}
          />
        </Section>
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
        <HistorySection record={{ type: "account", id: record.id }} />
      </div>
    </DetailPage>
  );
}
