import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { getDb } from "@/db";
import { listJobs } from "@/jobs";
import { getQueue } from "@/jobs/client";
import { requireUser } from "@/lib/auth/session";
import { readClockOffset, syncClock } from "@/lib/dev/clock";
import { appEnv } from "@/lib/env";
import { listFlags } from "@/lib/flags";
import { getProviders, providerMode } from "@/providers";
import {
  advanceClockAction,
  refreshAction,
  reseedAction,
  resetClockAction,
  runTestJobAction,
  setFlagAction,
} from "./actions";

export const metadata: Metadata = { title: "Dev tools · Leadline" };

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
const inputClass =
  "w-24 rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const time = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

/** Dev tools panel. The proxy answers 404 for this page in production. */
export default function DevToolsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-6">
      <Link href="/" className="text-sm text-zinc-500 hover:underline">
        ← Back
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Dev tools</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        For testing only. This page doesn&apos;t exist in production.
      </p>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading…</p>}>
        <Panel />
      </Suspense>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `${title.toLowerCase().replaceAll(" ", "-")}-heading`;
  return (
    <section
      aria-labelledby={id}
      className="mt-8 border-t border-zinc-200 pt-6 dark:border-zinc-800"
    >
      <h2 id={id} className="mb-3 text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function describeOffset(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const parts = [
    [Math.floor(minutes / 1440), "d"],
    [Math.floor((minutes % 1440) / 60), "h"],
    [minutes % 60, "min"],
  ] as const;
  return parts
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => `${amount} ${unit}`)
    .join(" ");
}

async function Panel() {
  await connection();
  const user = await requireUser();
  const db = getDb();
  await syncClock(db);
  const [offset, jobs, flags] = await Promise.all([
    readClockOffset(db),
    getQueue().then((queue) => listJobs(queue, 20)),
    user.membership ? listFlags(db, user.membership.workspaceId) : [],
  ]);

  return (
    <>
      <Section title="Environment">
        <p className="text-sm">
          APP_ENV <code>{appEnv()}</code> · PROVIDERS <code>{providerMode()}</code>
        </p>
      </Section>

      <Section title="Data">
        <form action={reseedAction} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">
            Leads
            <input name="leads" type="number" defaultValue={5000} min={0} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Reps
            <input
              name="reps"
              type="number"
              defaultValue={5}
              min={1}
              max={50}
              className={inputClass}
            />
          </label>
          <button type="submit" className={buttonClass}>
            Reset and reseed
          </button>
        </form>
        <p className="mt-2 text-xs text-zinc-500">
          Deletes everything and loads fresh seed data. The same numbers always give the same data.
        </p>
      </Section>

      <Section title="Clock">
        {providerMode() === "fake" ? (
          <>
            <p className="text-sm" data-testid="app-time">
              App time is {time.format(getProviders().clock.now())} UTC.{" "}
              {offset > 0
                ? `Ahead of real time by ${describeOffset(offset)}.`
                : "Showing real time."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                [10, "+10 min"],
                [60, "+1 hour"],
                [1440, "+1 day"],
              ].map(([minutes, label]) => (
                <form key={minutes} action={advanceClockAction}>
                  <input type="hidden" name="minutes" value={minutes} />
                  <button type="submit" className={buttonClass}>
                    {label}
                  </button>
                </form>
              ))}
              <form action={resetClockAction}>
                <button type="submit" className={buttonClass}>
                  Back to real time
                </button>
              </form>
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              Moves time for the app and the worker, to fire reminders and timeouts without waiting.
            </p>
          </>
        ) : (
          <p className="text-sm text-zinc-500">
            The clock can only be moved when PROVIDERS=fake. This server uses the real clock.
          </p>
        )}
      </Section>

      <Section title="Background jobs">
        <div className="flex flex-wrap gap-2">
          {[
            ["", "Run a test job"],
            ["once", "Run a job that fails once"],
            ["always", "Run a job that always fails"],
          ].map(([fail, label]) => (
            <form key={fail} action={runTestJobAction}>
              <input type="hidden" name="fail" value={fail} />
              <button type="submit" className={buttonClass}>
                {label}
              </button>
            </form>
          ))}
          <form action={refreshAction}>
            <button type="submit" className={buttonClass}>
              Refresh
            </button>
          </form>
        </div>
        {jobs.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">No jobs yet.</p>
        ) : (
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-1 pr-3 font-medium">Job</th>
                <th className="py-1 pr-3 font-medium">State</th>
                <th className="py-1 pr-3 font-medium">Retries</th>
                <th className="py-1 pr-3 font-medium">Queued (UTC)</th>
                <th className="py-1 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr
                  key={job.id}
                  className="border-t border-zinc-200 align-top dark:border-zinc-800"
                >
                  <td className="py-1.5 pr-3">{job.name}</td>
                  <td className="py-1.5 pr-3">{job.state}</td>
                  <td className="py-1.5 pr-3">{job.retries}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{time.format(job.createdOn)}</td>
                  <td className="py-1.5 font-mono text-xs break-all">
                    {job.output ? JSON.stringify(job.output).slice(0, 120) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-zinc-500">
          Jobs stay queued until the worker is running: <code>npm run worker</code>.
        </p>
      </Section>

      <Section title="Feature flags">
        {flags.length === 0 ? (
          <p className="text-sm text-zinc-500">Join a workspace to switch its flags.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {flags.map((flag) => (
              <li key={flag.name} className="flex items-center justify-between gap-4 text-sm">
                <span>
                  {flag.label}
                  <span className="ml-2 text-xs text-zinc-500">
                    {flag.name} · task {flag.task}
                  </span>
                </span>
                <form action={setFlagAction}>
                  <input type="hidden" name="flag" value={flag.name} />
                  <input type="hidden" name="enabled" value={String(!flag.enabled)} />
                  <button
                    type="submit"
                    className={buttonClass}
                    aria-label={`Turn ${flag.name} ${flag.enabled ? "off" : "on"}`}
                  >
                    {flag.enabled ? "On" : "Off"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-zinc-500">
          Flags apply to your workspace
          {user.membership ? ` (${user.membership.workspaceName})` : ""}. Everything is off until
          switched on here.
        </p>
      </Section>
    </>
  );
}
