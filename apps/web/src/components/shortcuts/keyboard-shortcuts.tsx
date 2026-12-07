"use client";

import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@leadline/ui/dialog";
import { useEffect, useState } from "react";
import { QUICK_ADD_SHORTCUT } from "@/components/record-form/quick-add.tsx";

/** The search box in the header carries aria-keyshortcuts="/"; "/" puts the cursor there. */
export const SEARCH_SHORTCUT = "/";
const HELP_SHORTCUT = "?";

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: [HELP_SHORTCUT], what: "Show this list" },
  { keys: [SEARCH_SHORTCUT], what: "Search everything" },
  {
    keys: QUICK_ADD_SHORTCUT.split("+"),
    what: "Add a contact, company, lead, deal or case (Option+N on a Mac)",
  },
  { keys: ["Esc"], what: "Close a dialog or menu" },
  { keys: ["↑", "↓", "Enter"], what: "Choose from suggestions, e.g. when picking a company" },
  { keys: ["Tab"], what: "Move to the next button or field; Shift+Tab goes back" },
];

/** True while the person is typing, when a letter key must type, not trigger a shortcut. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Keyboard shortcuts on every signed-in page: "?" opens a list of them (also the "?" button in
 * the header), "/" jumps to search. Alt+N for quick-add lives with quick-add.
 */
export function KeyboardShortcuts() {
  const [isOpen, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typingIn(event.target)) return;
      if (event.key === HELP_SHORTCUT) {
        event.preventDefault();
        setOpen(true);
      } else if (event.key === SEARCH_SHORTCUT) {
        const search = document.querySelector<HTMLInputElement>(
          `input[aria-keyshortcuts="${SEARCH_SHORTCUT}"]`,
        );
        if (search) {
          event.preventDefault();
          search.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-keyshortcuts={HELP_SHORTCUT}
        title={`Keyboard shortcuts (${HELP_SHORTCUT})`}
        onClick={() => {
          setOpen(true);
        }}
      >
        <span aria-hidden="true">?</span>
        <span className="sr-only">Keyboard shortcuts</span>
      </Button>
      <Dialog open={isOpen} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>
              These work anywhere in Leadline, except while you&apos;re typing in a field.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-3 text-sm">
            {SHORTCUTS.map(({ keys, what }) => (
              <div key={what} className="contents">
                <dt className="flex gap-1 whitespace-nowrap">
                  {keys.map((key) => (
                    <kbd
                      key={key}
                      className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs"
                    >
                      {key}
                    </kbd>
                  ))}
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
