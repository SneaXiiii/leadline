"use client";

import type { ListQuery } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@leadline/ui/dialog";
import { useId, useState } from "react";

/**
 * "Export" for a list view (task 4.9): the rows the list shows (search, filters and sort), as
 * .csv or .xlsx, with the columns chosen here (the visible ones to start with).
 */
export function ExportList({
  view,
  noun,
  columns,
}: {
  view: Omit<ListQuery, "cursor" | "limit">;
  noun: string;
  columns: { id: string; header: string; visible: boolean }[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<"csv" | "xlsx">("xlsx");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const download = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/exports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...view, format, columns: chosen }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "The export didn't work. Try again.");
        return;
      }
      const name =
        /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
        `export.${format}`;
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setOpen(false);
    } catch {
      setError("The export didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setChosen(columns.filter((c) => c.visible).map((c) => c.id));
          setError(undefined);
          setOpen(true);
        }}
      >
        Export
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export {noun}</DialogTitle>
            <DialogDescription>
              The {noun} this list shows now, with its search and filters.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-5">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Format</legend>
              {(
                [
                  ["xlsx", "Excel (.xlsx)"],
                  ["csv", "CSV (.csv)"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={`${id}-format`}
                    checked={format === value}
                    onChange={() => {
                      setFormat(value);
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Columns</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {columns.map((column) => (
                  <label key={column.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={chosen.includes(column.id)}
                      onChange={(e) => {
                        const on = e.target.checked;
                        // Keep the list's own column order.
                        setChosen((current) =>
                          columns
                            .map((c) => c.id)
                            .filter((c) => (c === column.id ? on : current.includes(c))),
                        );
                      }}
                    />
                    {column.header}
                  </label>
                ))}
              </div>
            </fieldset>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex flex-wrap gap-3">
              <Button disabled={busy || chosen.length === 0} onClick={() => void download()}>
                {busy ? "Preparing…" : "Download"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
