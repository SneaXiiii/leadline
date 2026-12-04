import type { Metadata } from "next";
import { loadDetail } from "@/components/record-detail/load.ts";
import {
  DetailPage,
  Facts,
  Phone,
  RelatedCases,
  RelatedDeals,
  RelatedList,
  Section,
} from "@/components/record-detail/parts.tsx";
import { countryName, formatDate } from "@/lib/format.ts";

export async function generateMetadata({
  params,
}: PageProps<"/companies/[id]">): Promise<Metadata> {
  const { record } = await loadDetail("account", (await params).id);
  return { title: `${record.name} · Companies · Leadline` };
}

export default async function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  const { record, contacts, deals, cases } = await loadDetail("account", (await params).id);
  const subtitle = [record.industry, record.city, countryName(record.country)]
    .filter(Boolean)
    .join(" · ");
  return (
    <DetailPage type="account" title={record.name} subtitle={subtitle}>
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
            ["Added", formatDate(record.createdAt)],
          ]}
        />
      </Section>
      <div className="grid gap-6">
        <Section title="Contacts" count={contacts.total}>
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
        <RelatedDeals deals={deals} />
        <RelatedCases cases={cases} />
      </div>
    </DetailPage>
  );
}
