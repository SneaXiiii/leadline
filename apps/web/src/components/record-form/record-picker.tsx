"use client";

import type { ListType } from "@leadline/core/schemas";
import { Input } from "@leadline/ui/input";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useTRPC } from "@/trpc/client.tsx";

const NOUNS: Record<ListType, string> = {
  contact: "contact",
  account: "company",
  lead: "lead",
  deal: "deal",
  case: "case",
};

/**
 * Pick one record by typing part of its name (the WAI-ARIA combobox pattern): arrow keys move
 * through the matches, Enter picks, Escape closes. Clearing the text unlinks the record.
 */
export function RecordPicker({
  id,
  type,
  value,
  label,
  onChange,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
}: {
  id?: string;
  type: ListType;
  /** The chosen record's id, or "". */
  value: string;
  /** The chosen record's name, shown in the box. */
  label: string;
  onChange: (value: string, label: string) => void;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const trpc = useTRPC();
  const listId = useId();
  const [text, setText] = useState(label);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Follow a choice made from outside (a prefilled link).
  const [shownLabel, setShownLabel] = useState(label);
  if (label !== shownLabel) {
    setShownLabel(label);
    setText(label);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(text.trim());
    }, 200);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  const results = useQuery({
    ...trpc.records.list.queryOptions({ type, q: search, limit: 8 }),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const options = (results.data?.rows ?? []).map((row) => ({
    id: row.id,
    name: typeof row.name === "string" && row.name ? row.name : "(no name)",
    detail: [row.email, row.company, row.city].find((v) => typeof v === "string" && v) as
      string | undefined,
  }));
  const optionId = (index: number) => `${listId}-${String(index)}`;

  const choose = (option: { id: string; name: string } | undefined) => {
    if (!option) return;
    onChange(option.id, option.name);
    setText(option.name);
    setOpen(false);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? optionId(active) : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder={`Search ${NOUNS[type]}s…`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
          if (e.target.value.trim() === "" && value) onChange("", "");
        }}
        onFocus={() => {
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
          // Typed text that wasn't picked doesn't count: show the current choice again.
          setText(value ? label : "");
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, Math.max(options.length - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open && options.length > 0) {
            e.preventDefault();
            choose(options[active]);
          } else if (e.key === "Escape" && open) {
            // Close the list, not the dialog around it.
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <div
        id={listId}
        role="listbox"
        aria-label={`Matching ${NOUNS[type]}s`}
        hidden={!open}
        className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-background p-1 shadow-md"
      >
        {options.length === 0 ? (
          <div role="presentation" className="px-2 py-1.5 text-sm text-muted-foreground">
            {results.isFetching ? "Searching…" : `No ${NOUNS[type]}s match.`}
          </div>
        ) : (
          options.map((option, index) => (
            <div
              key={option.id}
              id={optionId(index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className="cursor-pointer rounded px-2 py-1.5 text-sm aria-selected:bg-accent"
              // Pick before the input's blur closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(option);
              }}
              onMouseEnter={() => {
                setActive(index);
              }}
            >
              {option.name}
              {option.detail ? (
                <span className="ml-2 text-muted-foreground">{option.detail}</span>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
