"use client";

import type { ListType } from "@leadline/core/schemas";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadline/ui/dialog";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormValues } from "./fields.ts";
import { TYPE_NAMES } from "./quick-add.tsx";
import { RecordForm } from "./record-form.tsx";

/** The "Edit" button on a detail page: the record's form in a dialog, saved in place. */
export function EditRecord({
  type,
  record,
  name,
  defaults,
  labels,
}: {
  type: ListType;
  record: { id: string; version: number };
  name: string;
  defaults: FormValues;
  labels: Record<string, string>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const noun = TYPE_NAMES[type].toLowerCase();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Edit {noun}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {noun}</DialogTitle>
          <DialogDescription>
            Changes to {name || `this ${noun}`} are saved for everyone.
          </DialogDescription>
        </DialogHeader>
        <RecordForm
          // A fresh form each time, with the record's latest values and version.
          key={`${record.id}-${String(record.version)}`}
          type={type}
          mode="update"
          defaults={defaults}
          labels={labels}
          record={record}
          submitLabel="Save changes"
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
