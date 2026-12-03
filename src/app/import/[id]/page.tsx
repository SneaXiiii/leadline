import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/db";
import { hasRole } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { UserError } from "@/lib/errors";
import { button, muted, primaryButton } from "@/lib/ui";
import {
  ImportProgress,
  MappingForm,
  SheetOptionsForm,
  type MappingColumn,
} from "@/modules/import/forms";
import { customName, LEAD_FIELDS, SKIP } from "@/modules/import/mapping";
import { getImport, workspaceDefaultCountry, type Import } from "@/modules/import/service";
import { countryOptions } from "@/modules/leads/contact";
import { countDuplicateGroups } from "@/modules/leads/duplicates";

export const metadata: Metadata = { title: "Import · Leadline" };

export default function ImportDetailPage({ params }: PageProps<"/import/[id]">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-6">
      <Link href="/import" className="text-sm text-zinc-500 hover:underline">
        ← All imports
      </Link>
      <Suspense fallback={<p className={`mt-6 text-sm ${muted}`}>Loading…</p>}>
        <ImportDetail params={params} />
      </Suspense>
    </main>
  );
}

async function ImportDetail({ params }: Pick<PageProps<"/import/[id]">, "params">) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  if (!hasRole(user, "manager")) {
    return (
      <p role="alert" className={`mt-6 text-sm ${muted}`}>
        You don&apos;t have access to this page. Only managers and admins can import leads.
      </p>
    );
  }
  const db = getDb();
  let row: Import;
  try {
    row = await getImport(db, user, id);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    return (
      <p role="alert" className={`mt-6 text-sm ${muted}`}>
        {err.message}
      </p>
    );
  }

  return (
    <>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight" dir="auto">
        {row.fileName}
      </h1>
      {row.status === "ready" && <Mapping row={row} workspaceId={user.membership.workspaceId} />}
      {(row.status === "queued" || row.status === "running") && (
        <div className="mt-8">
          <ImportProgress
            importId={row.id}
            initial={{
              status: row.status,
              totalRows: row.totalRows,
              processedRows: row.processedRows,
            }}
          />
        </div>
      )}
      {row.status === "done" && <Result row={row} />}
      {(row.status === "failed" || row.status === "uploading") && (
        <div className="mt-8">
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {row.status === "failed"
              ? (row.error ?? "This import failed.")
              : "This upload never finished."}
          </p>
          <Link href="/import" className={`${button} mt-4 inline-block`}>
            Try again
          </Link>
        </div>
      )}
    </>
  );
}

async function Mapping({ row, workspaceId }: { row: Import; workspaceId: string }) {
  const columns: MappingColumn[] = row.headers.map((header, index) => {
    const target = row.columnMapping[header] ?? SKIP;
    const custom = customName(target);
    return {
      header,
      target: custom !== null ? "custom" : target,
      customName: custom ?? header,
      samples: row.sampleRows
        .map((values) => values[index] ?? "")
        .filter((value) => value !== "")
        .slice(0, 3),
    };
  });
  const defaultCountry = await workspaceDefaultCountry(getDb(), workspaceId);

  return (
    <>
      <p className={`mt-1 text-sm ${muted}`}>
        {(row.totalRows ?? 0).toLocaleString("en")} rows found
        {row.tab ? ` in the "${row.tab}" tab` : ""}, with the header on row {row.headerRow}. Check
        which column goes where, then start the import.
      </p>
      <section aria-labelledby="sheet-options-heading" className="mt-6">
        <h2 id="sheet-options-heading" className="sr-only">
          Sheet options
        </h2>
        <SheetOptionsForm
          // Re-reading the sheet changes what the form should show, so it starts over.
          key={`${row.tab}:${row.headerRow}`}
          importId={row.id}
          tabs={row.tabs}
          tab={row.tab}
          headerRow={row.headerRow}
        />
      </section>
      <section
        aria-labelledby="mapping-heading"
        className="mt-6 border-t border-zinc-200 pt-6 dark:border-zinc-800"
      >
        <h2 id="mapping-heading" className="mb-3 text-sm font-semibold">
          Map columns
        </h2>
        <MappingForm
          // A re-read sheet has different columns, so the form starts over.
          key={`${row.tab}:${row.headerRow}:${row.headers.join("|")}`}
          importId={row.id}
          columns={columns}
          fields={LEAD_FIELDS.map(({ id, label }) => ({ id, label }))}
          countries={countryOptions()}
          defaultCountry={defaultCountry}
          totalRows={row.totalRows ?? 0}
        />
      </section>
    </>
  );
}

async function Result({ row }: { row: Import }) {
  const duplicates = await countDuplicateGroups(getDb(), row.workspaceId);
  const list = `/leads?sourceId=${row.sourceId}`;
  return (
    <div className="mt-6">
      <p role="status" className="text-sm font-medium">
        Imported {row.importedRows.toLocaleString("en")} leads.
      </p>
      <ul className={`mt-3 flex flex-col gap-1 text-sm ${muted}`}>
        {row.skippedRows > 0 && (
          <li>{row.skippedRows.toLocaleString("en")} rows had nothing in the mapped columns.</li>
        )}
        {row.flaggedRows > 0 && (
          <li>
            {row.flaggedRows.toLocaleString("en")} have a phone or email that needs a look.{" "}
            <Link href={`${list}&review=1`} className="underline">
              Review them
            </Link>
          </li>
        )}
        {duplicates > 0 && (
          <li>
            {duplicates.toLocaleString("en")} possible duplicates in your workspace.{" "}
            <Link href="/leads/duplicates" className="underline">
              Review duplicates
            </Link>
          </li>
        )}
      </ul>
      <div className="mt-6 flex gap-2">
        <Link href={list} className={primaryButton}>
          View these leads
        </Link>
        <Link href="/import" className={button}>
          Import another
        </Link>
      </div>
    </div>
  );
}
