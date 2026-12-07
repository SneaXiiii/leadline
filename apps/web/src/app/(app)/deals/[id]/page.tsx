import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import { EditRecord } from "@/components/record-form/edit-record.tsx";
import { formDefaults } from "@/components/record-form/fields.ts";
import {
  customFacts,
  DetailPage,
  Facts,
  RecordLink,
  Section,
} from "@/components/record-detail/parts.tsx";
import { formatDate, formatMoney } from "@/lib/format.ts";
import { Timeline } from "@/components/timeline/timeline.tsx";
import { HistorySection } from "@/components/history/history-section.tsx";
import { TasksSection } from "@/components/tasks/tasks-section.tsx";
import { requireMember } from "@/lib/session.ts";

export async function generateMetadata({ params }: PageProps<"/deals/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("deal", (await params).id);
  return { title: `${record.name} · Deals · Leadline` };
}

export default async function DealPage({ params }: PageProps<"/deals/[id]">) {
  const member = await requireMember();
  const detail = await loadDetail("deal", (await params).id);
  const { record } = detail;
  const subtitle = [detail.stage, formatMoney(record.amountMinor, record.currency)]
    .filter(Boolean)
    .join(" · ");
  return (
    <DetailPage
      type="deal"
      id={record.id}
      title={record.name}
      subtitle={subtitle}
      actions={
        <EditRecord
          type="deal"
          record={record}
          name={record.name}
          defaults={formDefaults("deal", record)}
          labels={{ accountId: detail.company?.name ?? "", contactId: detail.contact?.name ?? "" }}
        />
      }
    >
      <div className="grid gap-6">
        <Section title="Details">
          <Facts
            items={[
              ["Pipeline", detail.pipeline],
              ["Stage", detail.stage],
              ["Amount", formatMoney(record.amountMinor, record.currency)],
              ["Expected close", formatDate(record.expectedCloseDate)],
              ["Closed", formatDate(record.closedAt)],
              ["Added", formatDate(record.createdAt)],
              ...customFacts(detail.fields, record.customFields),
            ]}
          />
        </Section>
        <Section title="Who it's with">
          <Facts
            items={[
              ["Company", <RecordLink key="company" type="account" to={detail.company} />],
              ["Contact", <RecordLink key="contact" type="contact" to={detail.contact} />],
            ]}
          />
        </Section>
      </div>
      <div className="grid gap-6">
        <Timeline record={{ type: "deal", id: record.id }} />
        <TasksSection
          record={{ type: "deal", id: record.id }}
          zone={detail.contact?.timezone ?? member.workspaceTimezone}
          canCallback={detail.contact !== null}
        />
        <HistorySection record={{ type: "deal", id: record.id }} />
      </div>
    </DetailPage>
  );
}
