"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { errorText, inputClass, muted, primaryButton, quietButton } from "@/lib/ui";
import { useHydrated } from "@/lib/use-hydrated";
import {
  connectSheetAction,
  createUploadAction,
  finishUploadAction,
  setSheetOptionsAction,
  startImportAction,
} from "./actions";

function ErrorMessage({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className={errorText}>
      {message}
    </p>
  );
}

/**
 * Picks a spreadsheet and sends it straight to storage, then opens the mapping screen.
 * The file never passes through the app server, so its size isn't limited by the host.
 */
export function UploadForm({ maxBytes }: { maxBytes: number }) {
  const input = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const [step, setStep] = useState<"idle" | "sending" | "reading">("idle");
  const [error, setError] = useState<string>();

  async function upload(file: File) {
    setError(undefined);
    setStep("sending");
    try {
      const created = await createUploadAction({ fileName: file.name, size: file.size });
      if ("error" in created) return setError(created.error);

      const sent = await fetch(created.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      if (!sent.ok) return setError("The upload didn't go through. Please try again.");

      setStep("reading");
      // On success this redirects to the mapping screen and never returns.
      const finished = await finishUploadAction(created.importId);
      if (finished?.error) setError(finished.error);
    } catch {
      setError("The upload didn't go through. Check your connection and try again.");
    } finally {
      setStep("idle");
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Spreadsheet file
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          disabled={!hydrated || step !== "idle"}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
          className={`${inputClass} file:mr-3 file:rounded file:border-0 file:bg-zinc-100 file:px-3 file:py-1 file:text-sm dark:file:bg-zinc-800`}
        />
      </label>
      <p className={`text-xs ${muted}`}>
        Excel (.xlsx) or CSV, up to {Math.round(maxBytes / (1024 * 1024))} MB.
      </p>
      {step !== "idle" && (
        <p role="status" className="text-sm">
          {step === "sending" ? "Uploading…" : "Reading the file…"}
        </p>
      )}
      <ErrorMessage message={error} />
    </div>
  );
}

export function ConnectSheetForm({ hint }: { hint?: string }) {
  const [state, action, pending] = useActionState(connectSheetAction, {});
  const hydrated = useHydrated();
  return (
    <form action={action} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm font-medium">
          Google Sheet link
          <input
            name="link"
            required
            placeholder="https://docs.google.com/spreadsheets/d/…"
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={!hydrated || pending} className={primaryButton}>
          {pending ? "Opening…" : "Connect sheet"}
        </button>
      </div>
      {hint && <p className={`text-xs ${muted}`}>{hint}</p>}
      <ErrorMessage message={state.error} />
    </form>
  );
}

/** Tab and header row, for when the guess was wrong. Changing either re-reads the sheet. */
export function SheetOptionsForm({
  importId,
  tabs,
  tab,
  headerRow,
}: {
  importId: string;
  tabs: string[];
  tab: string | null;
  headerRow: number | null;
}) {
  const [state, action, pending] = useActionState(setSheetOptionsAction, {});
  const hydrated = useHydrated();
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="importId" value={importId} />
      <div className="flex flex-wrap items-end gap-3">
        {tabs.length > 1 && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            Tab
            <select name="tab" defaultValue={tab ?? ""} className={inputClass}>
              {tabs.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium">
          Header row
          <input
            name="headerRow"
            type="number"
            min={1}
            // A new tab has its own header row, so the field follows what was found.
            key={`${tab}:${headerRow}`}
            defaultValue={headerRow ?? 1}
            className={`${inputClass} w-24`}
          />
        </label>
        <button type="submit" disabled={!hydrated || pending} className={quietButton}>
          {pending ? "Reading…" : "Re-read sheet"}
        </button>
      </div>
      <ErrorMessage message={state.error} />
    </form>
  );
}

export interface MappingColumn {
  header: string;
  /** A lead field id, "custom" or "skip". */
  target: string;
  /** Name of the custom field when the target is "custom". */
  customName: string;
  samples: string[];
}

/** The column-mapping step: one row per sheet column, each with the field it feeds. */
export function MappingForm({
  importId,
  columns,
  fields,
  countries,
  defaultCountry,
  totalRows,
}: {
  importId: string;
  columns: MappingColumn[];
  fields: { id: string; label: string }[];
  countries: { code: string; name: string }[];
  defaultCountry: string | null;
  totalRows: number;
}) {
  const [state, action, pending] = useActionState(startImportAction, {});
  const [targets, setTargets] = useState(() => columns.map((column) => column.target));
  const hydrated = useHydrated();

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="importId" value={importId} />
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className={`text-xs ${muted}`}>
            <tr>
              <th className="py-2 pr-4 font-medium">Column in your sheet</th>
              <th className="py-2 pr-4 font-medium">Examples</th>
              <th className="py-2 font-medium">Goes to</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column, index) => (
              <tr
                key={index}
                className="border-t border-zinc-200 align-top dark:border-zinc-800"
                data-testid={`column-${column.header}`}
              >
                <th scope="row" className="py-2 pr-4 font-medium" dir="auto">
                  {column.header}
                </th>
                <td className={`max-w-xs py-2 pr-4 text-xs ${muted}`} dir="auto">
                  {column.samples.length > 0 ? column.samples.join(" · ") : "(empty)"}
                </td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <select
                      name={`target.${index}`}
                      aria-label={`Field for ${column.header}`}
                      value={targets[index]}
                      onChange={(event) =>
                        setTargets(targets.map((t, i) => (i === index ? event.target.value : t)))
                      }
                      className={inputClass}
                    >
                      <optgroup label="Lead fields">
                        {fields.map((field) => (
                          <option key={field.id} value={field.id}>
                            {field.label}
                          </option>
                        ))}
                      </optgroup>
                      <option value="custom">Keep as a custom field</option>
                      <option value="skip">Don&apos;t import</option>
                    </select>
                    {targets[index] === "custom" && (
                      <input
                        name={`custom.${index}`}
                        aria-label={`Custom field name for ${column.header}`}
                        defaultValue={column.customName}
                        maxLength={60}
                        required
                        dir="auto"
                        className={`${inputClass} w-44`}
                      />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <label className="flex max-w-sm flex-col gap-1 text-sm font-medium">
        Default country for phone numbers
        <select name="defaultCountry" defaultValue={defaultCountry ?? ""} className={inputClass}>
          <option value="">No default</option>
          {countries.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </select>
        <span className={`text-xs font-normal ${muted}`}>
          Used for numbers written without a country code, like 0300 1234567. A Country column in
          the sheet wins over this. Numbers that still can&apos;t be read are flagged for review,
          never guessed.
        </span>
      </label>

      <ErrorMessage message={state.error} />
      <div>
        <button type="submit" disabled={!hydrated || pending} className={primaryButton}>
          {pending ? "Starting…" : `Import ${totalRows.toLocaleString("en")} rows`}
        </button>
      </div>
    </form>
  );
}

interface Progress {
  status: string;
  totalRows: number | null;
  processedRows: number;
}

/** Shows how far a running import is, asking the server every second until it finishes. */
export function ImportProgress({ importId, initial }: { importId: string; initial: Progress }) {
  const router = useRouter();
  const [progress, setProgress] = useState(initial);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(`/api/imports/${importId}`, { cache: "no-store" });
        if (response.ok && !stopped) {
          const next = (await response.json()) as Progress;
          setProgress(next);
          if (next.status === "done" || next.status === "failed") {
            // The page itself shows the result.
            router.refresh();
            return;
          }
        }
      } catch {
        // A dropped request just means the next one is tried.
      }
      if (!stopped) timer = setTimeout(poll, 1000);
    }
    timer = setTimeout(poll, 500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [importId, router]);

  const total = progress.totalRows ?? 0;
  const done = Math.min(progress.processedRows, total);
  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <p className="text-sm font-medium">
        {progress.status === "queued" ? "Waiting to start…" : "Importing…"}
      </p>
      <progress
        value={done}
        max={Math.max(total, 1)}
        aria-label="Import progress"
        className="h-2 w-full max-w-md"
      />
      <p className={`text-sm ${muted}`}>
        {done.toLocaleString("en")} of {total.toLocaleString("en")} rows
      </p>
    </div>
  );
}
