"use client";

import type { SavedRecord } from "@leadline/core";
import { LIST_TYPES, type ListType } from "@leadline/core/schemas";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@leadline/ui/dialog";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { recordPath } from "@/lib/record-paths.ts";
import type { FormValues } from "./fields.ts";
import { RecordForm } from "./record-form.tsx";

export const TYPE_NAMES: Record<ListType, string> = {
  contact: "Contact",
  account: "Company",
  lead: "Lead",
  deal: "Deal",
  case: "Case",
};

/** What to start the form with: links to other records and their names. */
export interface Prefill {
  values: FormValues;
  labels: Record<string, string>;
}

interface QuickAddApi {
  /** Opens the quick-add dialog, on the given type (default: the page's) with links filled in. */
  open: (type?: ListType, prefill?: Prefill) => void;
}

const QuickAddContext = createContext<QuickAddApi | null>(null);

export function useQuickAdd(): QuickAddApi {
  const api = useContext(QuickAddContext);
  if (!api) throw new Error("useQuickAdd needs <QuickAddProvider>");
  return api;
}

/** The record type a page is about: /deals and /deals/… start the dialog on a deal. */
function typeForPath(pathname: string): ListType {
  const first = pathname.split("/")[1];
  const byPath: Record<string, ListType> = {
    contacts: "contact",
    companies: "account",
    leads: "lead",
    deals: "deal",
    cases: "case",
  };
  return (first ? byPath[first] : undefined) ?? "contact";
}

/** The keyboard shortcut, as aria-keyshortcuts names it. */
export const QUICK_ADD_SHORTCUT = "Alt+N";

/** Follow-up records worth adding right after this one, with the links they'd carry. */
function followUps(saved: SavedRecord): { type: ListType; prefill: Prefill }[] {
  if (saved.type === "contact") {
    const values: FormValues = { contactId: saved.id };
    const labels: Record<string, string> = { contactId: saved.name };
    if (saved.accountId) values.accountId = saved.accountId;
    return (["deal", "case"] as const).map((type) => ({ type, prefill: { values, labels } }));
  }
  if (saved.type === "account") {
    const prefill = { values: { accountId: saved.id }, labels: { accountId: saved.name } };
    return (["contact", "deal", "case"] as const).map((type) => ({ type, prefill }));
  }
  return [];
}

/**
 * Quick-add, reachable from every signed-in page: the "New" button in the header or Alt+N opens
 * a dialog to create any record type without leaving the page. After a save it offers to open
 * the record or add a linked one (a deal or case for a new contact, say).
 */
export function QuickAddProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setOpen] = useState(false);
  const [type, setType] = useState<ListType>("contact");
  const [prefill, setPrefill] = useState<Prefill>({ values: {}, labels: {} });
  const [saved, setSaved] = useState<SavedRecord | null>(null);
  // Remounts the form for each new start, so it never shows the last one's values.
  const [formKey, setFormKey] = useState(0);

  const start = useCallback((next: ListType, fill: Prefill = { values: {}, labels: {} }) => {
    setType(next);
    setPrefill(fill);
    setSaved(null);
    setFormKey((k) => k + 1);
  }, []);

  const open = useCallback(
    (next?: ListType, fill?: Prefill) => {
      start(next ?? typeForPath(pathname), fill);
      setOpen(true);
    },
    [pathname, start],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === "KeyN") {
        event.preventDefault();
        open();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const api = useMemo(() => ({ open }), [open]);
  const noun = TYPE_NAMES[type].toLowerCase();

  return (
    <QuickAddContext value={api}>
      {children}
      <Dialog open={isOpen} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{saved ? `${TYPE_NAMES[saved.type]} added` : `New ${noun}`}</DialogTitle>
            <DialogDescription>
              {saved
                ? "Open it, or add something linked to it."
                : `Add a ${noun} without leaving this page.`}
            </DialogDescription>
          </DialogHeader>
          {saved ? (
            <div className="grid gap-4">
              <p className="text-sm" role="status">
                Saved{" "}
                <Link
                  href={recordPath(saved.type, saved.id)}
                  className="font-medium underline underline-offset-4"
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  {saved.name || "(no name)"}
                </Link>
                .
              </p>
              <div className="flex flex-wrap gap-2">
                {followUps(saved).map((next) => (
                  <Button
                    key={next.type}
                    variant="outline"
                    onClick={() => {
                      start(next.type, next.prefill);
                    }}
                  >
                    Add a {TYPE_NAMES[next.type].toLowerCase()} for {saved.name}
                  </Button>
                ))}
                <Button
                  variant="outline"
                  onClick={() => {
                    start(saved.type);
                  }}
                >
                  Add another {TYPE_NAMES[saved.type].toLowerCase()}
                </Button>
                <Button
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          ) : (
            <>
              <fieldset className="flex flex-wrap gap-1">
                <legend className="sr-only">What to add</legend>
                {LIST_TYPES.map((option) => (
                  <label
                    key={option}
                    className="cursor-pointer rounded-md border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                  >
                    <input
                      type="radio"
                      name="quick-add-type"
                      value={option}
                      checked={type === option}
                      className="sr-only"
                      onChange={() => {
                        start(option);
                      }}
                    />
                    {TYPE_NAMES[option]}
                  </label>
                ))}
              </fieldset>
              <RecordForm
                key={formKey}
                type={type}
                mode="create"
                defaults={prefill.values}
                labels={prefill.labels}
                submitLabel={`Add ${noun}`}
                onSaved={(record) => {
                  setSaved(record);
                  // Detail pages on screen show the new record in their related lists.
                  router.refresh();
                }}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </QuickAddContext>
  );
}

/** The header's "New" button. */
export function QuickAddButton() {
  const { open } = useQuickAdd();
  return (
    <Button
      size="sm"
      aria-keyshortcuts={QUICK_ADD_SHORTCUT}
      title={`New record (${QUICK_ADD_SHORTCUT})`}
      onClick={() => {
        open();
      }}
    >
      New
    </Button>
  );
}

/** A button that opens quick-add on one type with links filled in, e.g. "Add a case". */
export function AddRelatedButton({
  type,
  prefill,
  children,
}: {
  type: ListType;
  prefill: Prefill;
  children: React.ReactNode;
}) {
  const { open } = useQuickAdd();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        open(type, prefill);
      }}
    >
      {children}
    </Button>
  );
}
