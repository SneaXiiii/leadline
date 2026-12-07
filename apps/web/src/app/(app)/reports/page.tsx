import { getReports } from "@leadline/core";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getDb } from "@/lib/db.ts";
import { labelOf } from "@/lib/format.ts";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Reports · Leadline" };

// A local date ("2026-12-07") as "Mon 7 Dec", read as a date, not a moment in some timezone.
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const day = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

const ACTIVITY_COLUMNS = [
  ["call", "Calls"],
  ["email", "Emails"],
  ["whatsapp", "WhatsApp"],
  ["meeting", "Meetings"],
  ["note", "Notes"],
] as const;

const cell = "px-3 py-2";
const number = `${cell} text-right tabular-nums`;

function Report({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid content-start gap-3 rounded-xl border p-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A two-column table of counts with a bar for each, longest bar for the largest count. */
function Counts({
  label,
  unit,
  rows,
}: {
  label: string;
  unit: string;
  rows: { key: string; name: ReactNode; count: number }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b">
          <th scope="col" className={`${cell} text-left font-medium`}>
            {label}
          </th>
          <th scope="col" className={`${number} font-medium`}>
            {unit}
          </th>
          <th scope="col" className={`${cell} w-1/3`}>
            <span className="sr-only">Share</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-b last:border-0">
            <th scope="row" className={`${cell} text-left font-normal`}>
              {row.name}
            </th>
            <td className={number}>{row.count.toLocaleString("en-US")}</td>
            <td className={cell}>
              <div
                aria-hidden="true"
                className="h-2 rounded-full bg-primary/70"
                style={{ width: `${(row.count / max) * 100}%` }}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Task 6.5: leads by status, deals by stage, activity per person this week, open cases. */
export default async function ReportsPage() {
  const member = await requireMember();
  const reports = await getReports(getDb(), member);
  const scope =
    member.role === "admin"
      ? "Everything in the workspace."
      : member.role === "manager"
        ? "Your records and your team's."
        : "The records you own.";

  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      <p className="text-muted-foreground">
        {scope} Archived records aren&apos;t counted. Numbers are as of when this page loaded.
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Report title="Leads by status">
          <Counts
            label="Status"
            unit="Leads"
            rows={reports.leadsByStatus.map((r) => ({
              key: r.status,
              name: (
                <Link
                  href={`/leads?status=${r.status}`}
                  className="underline-offset-4 hover:underline"
                >
                  {labelOf(r.status)}
                </Link>
              ),
              count: r.leads,
            }))}
          />
        </Report>

        {reports.dealsByStage.map((pipeline) => (
          <Report
            key={pipeline.pipelineId}
            title={
              reports.dealsByStage.length > 1
                ? `Deals by stage: ${pipeline.name}`
                : "Deals by stage"
            }
          >
            <Counts
              label="Stage"
              unit="Deals"
              rows={pipeline.stages.map((s) => ({ key: s.stageId, name: s.name, count: s.deals }))}
            />
          </Report>
        ))}

        <Report title="Open cases by status">
          {reports.openCasesByStatus.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No open case statuses. An admin can add them in Settings.
            </p>
          ) : (
            <Counts
              label="Status"
              unit="Cases"
              rows={reports.openCasesByStatus.map((s) => ({
                key: s.statusId,
                name: s.name,
                count: s.cases,
              }))}
            />
          )}
        </Report>

        <Report
          title="Activity this week"
          note={`Timeline entries each person logged, ${day(reports.week.from)} to ${day(reports.week.to)} (${member.workspaceTimezone.replace("_", " ")} time).`}
        >
          <div
            role="group"
            aria-label="Activity per person"
            // Focusable so keyboard users can scroll the table sideways on a narrow screen.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="overflow-x-auto rounded focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b">
                  <th scope="col" className={`${cell} text-left font-medium`}>
                    Person
                  </th>
                  {ACTIVITY_COLUMNS.map(([type, header]) => (
                    <th key={type} scope="col" className={`${number} font-medium`}>
                      {header}
                    </th>
                  ))}
                  <th scope="col" className={`${number} font-medium`}>
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {reports.activityThisWeek.map((person) => (
                  <tr key={person.userId ?? "former"} className="border-b last:border-0">
                    <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                      {person.name}
                    </th>
                    {ACTIVITY_COLUMNS.map(([type]) => (
                      <td key={type} className={number}>
                        {person.byType[type].toLocaleString("en-US")}
                      </td>
                    ))}
                    <td className={`${number} font-medium`}>
                      {person.total.toLocaleString("en-US")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Report>
      </div>
    </main>
  );
}
