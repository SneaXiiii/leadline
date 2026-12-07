"use client";

import { Button } from "@leadline/ui/button";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

/** Start an import: upload a .csv or .xlsx file, or paste a Google Sheet's share link. */
export function StartImport() {
  const trpc = useTRPC();
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string>();
  const open = (importId: string) => {
    router.push(`/imports/${importId}`);
  };
  const fromSheet = useMutation(
    trpc.imports.fromGoogleSheet.mutationOptions({
      onSuccess: (summary) => {
        open(summary.id);
      },
      onError: (e) => {
        setLinkError(e.message);
      },
    }),
  );

  const upload = async () => {
    if (!file) {
      setUploadError("Choose a file.");
      return;
    }
    setUploading(true);
    setUploadError(undefined);
    const form = new FormData();
    form.set("file", file);
    try {
      const response = await fetch("/api/imports", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as {
        id?: string;
        message?: string;
      } | null;
      if (!response.ok || !body?.id) {
        setUploadError(body?.message ?? "That file didn't upload. Try again.");
        return;
      }
      open(body.id);
    } catch {
      setUploadError("That file didn't upload. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <section aria-labelledby={`${id}-file`} className="grid content-start gap-4">
        <h2 id={`${id}-file`} className="text-lg font-semibold">
          Upload a file
        </h2>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void upload();
          }}
          noValidate
        >
          <Field
            id={`${id}-sheet`}
            label="Sheet"
            hint=".csv or .xlsx, up to 20 MB. For an .xlsx you can pick the tab next."
            error={uploadError}
          >
            <Input
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setUploadError(undefined);
              }}
            />
          </Field>
          <div>
            <Button type="submit" disabled={uploading}>
              {uploading ? "Uploading…" : "Upload"}
            </Button>
          </div>
        </form>
      </section>

      <section aria-labelledby={`${id}-google`} className="grid content-start gap-4">
        <h2 id={`${id}-google`} className="text-lg font-semibold">
          Or import a Google Sheet
        </h2>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setLinkError(undefined);
            fromSheet.mutate({ link });
          }}
        >
          <Field
            id={`${id}-link`}
            label="Link to the sheet"
            hint={
              'In Google Sheets, choose Share, then "Anyone with the link" as viewer, and copy the link.'
            }
            error={linkError}
          >
            <Input
              type="url"
              inputMode="url"
              value={link}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              onChange={(e) => {
                setLink(e.target.value);
              }}
            />
          </Field>
          <div>
            <Button type="submit" variant="outline" disabled={fromSheet.isPending}>
              {fromSheet.isPending ? "Fetching the sheet…" : "Import from Google Sheets"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
