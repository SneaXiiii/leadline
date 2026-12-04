import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import {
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

const nameOf = (c: { firstName: string; lastName: string }) =>
  `${c.firstName} ${c.lastName}`.trim();

export async function generateMetadata({ params }: PageProps<"/contacts/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("contact", (await params).id);
  return { title: `${nameOf(record)} · Contacts · Leadline` };
}

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const { record, company, deals, cases, leads } = await loadDetail("contact", (await params).id);
  const subtitle = [record.title, company?.name].filter(Boolean).join(" at ");
  return (
    <DetailPage type="contact" title={nameOf(record)} subtitle={subtitle}>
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
            ["Added", formatDate(record.createdAt)],
            ["Updated", formatDate(record.updatedAt)],
          ]}
        />
      </Section>
      <div className="grid gap-6">
        <RelatedDeals deals={deals} />
        <RelatedCases cases={cases} />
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
      </div>
    </DetailPage>
  );
}
