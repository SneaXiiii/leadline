import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/db";
import { hasRole } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { DEMO_SHEET_ID } from "@/lib/dev/fake-sheet";
import { muted } from "@/lib/ui";
import { ConnectSheetForm, UploadForm } from "@/modules/import/forms";
import { listImports } from "@/modules/import/service";
import { googleCredentialsFromEnv, MAX_UPLOAD_BYTES, providerMode } from "@/providers";

export const metadata: Metadata = { title: "Import · Leadline" };

const STATUS_LABELS: Record<string, string> = {
  uploading: "Uploading",
  ready: "Waiting for column mapping",
  queued: "Waiting to start",
  running: "Importing",
  done: "Done",
  failed: "Failed",
};

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function ImportPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-6">
      <Link href="/" className="text-sm text-zinc-500 hover:underline">
        ← Back
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Import leads</h1>
      <Suspense fallback={<p className={`mt-6 text-sm ${muted}`}>Loading…</p>}>
        <Imports />
      </Suspense>
    </main>
  );
}

async function Imports() {
  const user = await requireUser();
  if (!hasRole(user, "manager")) {
    return (
      <p role="alert" className={`mt-6 text-sm ${muted}`}>
        You don&apos;t have access to this page. Only managers and admins can import leads.
      </p>
    );
  }
  const imports = await listImports(getDb(), user);
  const sheetHint =
    providerMode() === "fake"
      ? `This server uses a fake sheet. Type ${DEMO_SHEET_ID} to connect the demo sheet.`
      : googleCredentialsFromEnv()
        ? `Share the sheet with ${googleCredentialsFromEnv()!.clientEmail} first (view access is enough).`
        : undefined;

  return (
    <>
      <p className={`mt-1 text-sm ${muted}`}>
        Bring in a spreadsheet of leads. You&apos;ll pick which column is which before anything is
        imported.
      </p>

      <section aria-labelledby="upload-heading" className="mt-8">
        <h2 id="upload-heading" className="mb-3 text-sm font-semibold">
          Upload a file
        </h2>
        <UploadForm maxBytes={MAX_UPLOAD_BYTES} />
      </section>

      <section
        aria-labelledby="sheet-heading"
        className="mt-8 border-t border-zinc-200 pt-6 dark:border-zinc-800"
      >
        <h2 id="sheet-heading" className="mb-3 text-sm font-semibold">
          Or connect a Google Sheet
        </h2>
        <ConnectSheetForm hint={sheetHint} />
      </section>

      <section
        aria-labelledby="recent-heading"
        className="mt-8 border-t border-zinc-200 pt-6 dark:border-zinc-800"
      >
        <h2 id="recent-heading" className="mb-3 text-sm font-semibold">
          Recent imports
        </h2>
        {imports.length === 0 ? (
          <p className={`text-sm ${muted}`}>Nothing imported yet.</p>
        ) : (
          <ul>
            {imports.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-4 border-b border-zinc-200 py-3 text-sm dark:border-zinc-800"
              >
                <span>
                  <Link href={`/import/${row.id}`} className="font-medium hover:underline">
                    {row.fileName}
                  </Link>
                  <span className={`block text-xs ${muted}`}>
                    {when.format(row.createdAt)}
                    {row.createdBy ? ` · ${row.createdBy}` : ""}
                  </span>
                </span>
                <span className={`text-right text-xs ${muted}`}>
                  {STATUS_LABELS[row.status]}
                  {row.status === "done" && (
                    <span className="block">{row.importedRows.toLocaleString("en")} leads</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
