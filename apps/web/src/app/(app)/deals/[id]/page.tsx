import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import { DetailPage, Facts, RecordLink, Section } from "@/components/record-detail/parts.tsx";
import { formatDate, formatMoney } from "@/lib/format.ts";

export async function generateMetadata({ params }: PageProps<"/deals/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("deal", (await params).id);
  return { title: `${record.name} · Deals · Leadline` };
}

export default async function DealPage({ params }: PageProps<"/deals/[id]">) {
  const detail = await loadDetail("deal", (await params).id);
  const { record } = detail;
  const subtitle = [detail.stage, formatMoney(record.amountMinor, record.currency)]
    .filter(Boolean)
    .join(" · ");
  return (
    <DetailPage type="deal" title={record.name} subtitle={subtitle}>
      <Section title="Details">
        <Facts
          items={[
            ["Pipeline", detail.pipeline],
            ["Stage", detail.stage],
            ["Amount", formatMoney(record.amountMinor, record.currency)],
            ["Expected close", formatDate(record.expectedCloseDate)],
            ["Closed", formatDate(record.closedAt)],
            ["Added", formatDate(record.createdAt)],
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
    </DetailPage>
  );
}
