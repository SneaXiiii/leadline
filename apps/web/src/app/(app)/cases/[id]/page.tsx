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
import { formatDate } from "@/lib/format.ts";
import { Timeline } from "@/components/timeline/timeline.tsx";
import { HistorySection } from "@/components/history/history-section.tsx";
import { TasksSection } from "@/components/tasks/tasks-section.tsx";
import { requireMember } from "@/lib/session.ts";

export async function generateMetadata({ params }: PageProps<"/cases/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("case", (await params).id);
  return { title: `${record.subject} · Cases · Leadline` };
}

export default async function CasePage({ params }: PageProps<"/cases/[id]">) {
  const member = await requireMember();
  const detail = await loadDetail("case", (await params).id);
  const { record } = detail;
  return (
    <DetailPage
      type="case"
      id={record.id}
      title={record.subject}
      subtitle={`${detail.status} · ${detail.priority} priority`}
      actions={
        <EditRecord
          type="case"
          record={record}
          name={record.subject}
          defaults={formDefaults("case", record)}
          labels={{ accountId: detail.company?.name ?? "", contactId: detail.contact?.name ?? "" }}
        />
      }
    >
      <div className="grid gap-6">
        <Section title="Details">
          <Facts
            items={[
              ["Status", detail.status],
              ["Priority", detail.priority],
              ["Contact", <RecordLink key="contact" type="contact" to={detail.contact} />],
              ["Company", <RecordLink key="company" type="account" to={detail.company} />],
              ["Opened", formatDate(record.createdAt)],
              ["Closed", formatDate(record.closedAt)],
              ...customFacts(detail.fields, record.customFields),
            ]}
          />
        </Section>
        <Section title="Description">
          {record.description ? (
            <p className="text-sm break-words whitespace-pre-line">{record.description}</p>
          ) : (
            <p className="text-sm text-muted-foreground">No description.</p>
          )}
        </Section>
      </div>
      <div className="grid gap-6">
        <Timeline record={{ type: "case", id: record.id }} />
        <TasksSection
          record={{ type: "case", id: record.id }}
          zone={detail.contact?.timezone ?? member.workspaceTimezone}
          canCallback={detail.contact !== null}
        />
        <HistorySection record={{ type: "case", id: record.id }} />
      </div>
    </DetailPage>
  );
}
