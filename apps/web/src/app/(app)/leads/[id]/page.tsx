import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import { ConvertLead } from "@/components/record-form/convert-lead.tsx";
import { EditRecord } from "@/components/record-form/edit-record.tsx";
import { formDefaults } from "@/components/record-form/fields.ts";
import {
  customFacts,
  lastContacted,
  DetailPage,
  Facts,
  Phone,
  RecordLink,
  Section,
} from "@/components/record-detail/parts.tsx";
import { formatDate, labelOf } from "@/lib/format.ts";
import { Timeline } from "@/components/timeline/timeline.tsx";
import { HistorySection } from "@/components/history/history-section.tsx";
import { TasksSection } from "@/components/tasks/tasks-section.tsx";
import { CallClaim } from "@/components/queue/call-claim.tsx";
import { NextLead } from "@/components/queue/next-lead.tsx";
import { requireMember } from "@/lib/session.ts";

const nameOf = (l: { firstName: string; lastName: string; companyName: string | null }) =>
  `${l.firstName} ${l.lastName}`.trim() || (l.companyName ?? "");

export async function generateMetadata({ params }: PageProps<"/leads/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("lead", (await params).id);
  return { title: `${nameOf(record)} · Leads · Leadline` };
}

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  const member = await requireMember();
  const { record, contact, company, deal, fields } = await loadDetail("lead", (await params).id);
  const subtitle = [record.title, record.companyName].filter(Boolean).join(" at ");
  return (
    <DetailPage
      type="lead"
      id={record.id}
      title={nameOf(record)}
      subtitle={subtitle}
      notice={record.convertedAt ? null : <CallClaim leadId={record.id} />}
      actions={
        record.convertedAt ? null : (
          <>
            <NextLead variant="outline" />
            <ConvertLead
              lead={{
                id: record.id,
                version: record.version,
                name: nameOf(record),
                companyName: record.companyName,
              }}
            />
            <EditRecord
              type="lead"
              record={record}
              name={nameOf(record)}
              defaults={formDefaults("lead", record)}
              labels={{}}
            />
          </>
        )
      }
    >
      <div className="grid gap-6">
        <Section title="Details">
          <Facts
            items={[
              ["Status", labelOf(record.status)],
              ["Company", record.companyName],
              ["Title", record.title],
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
              ["Source", record.source],
              ["Last contacted", lastContacted(record.lastContactedAt, record.lastInteractionType)],
              ["Added", formatDate(record.createdAt)],
              ...customFacts(fields, record.customFields),
            ]}
          />
        </Section>
        <Section title="Conversion">
          {record.convertedAt ? (
            <Facts
              items={[
                ["Converted", formatDate(record.convertedAt)],
                ["Contact", <RecordLink key="contact" type="contact" to={contact} />],
                ["Company", <RecordLink key="company" type="account" to={company} />],
                ["Deal", <RecordLink key="deal" type="deal" to={deal} />],
              ]}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Not converted yet.</p>
          )}
        </Section>
      </div>
      <div className="grid gap-6">
        <Timeline record={{ type: "lead", id: record.id }} />
        <TasksSection
          record={{ type: "lead", id: record.id }}
          zone={member.workspaceTimezone}
          canCallback={false}
        />
        <HistorySection record={{ type: "lead", id: record.id }} />
      </div>
    </DetailPage>
  );
}
