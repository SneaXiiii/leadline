"use client";

import { useEffect, useRef } from "react";

/** Closes the menu `element` sits in and returns focus to its toggle. */
export function closeMenu(element: Element): void {
  const menu = element.closest("details");
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary")?.focus();
}

/** A small disclosure menu (native <details>), so it works with keyboard and screen readers. */
export function Menu({
  label,
  count = 0,
  wide = false,
  children,
}: {
  label: string;
  count?: number;
  /** A wider panel, for menus that hold a form. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Close on Escape or a click elsewhere, so an open menu never covers the page.
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current;
      if (!menu?.open) return;
      const outside = event instanceof MouseEvent && !menu.contains(event.target as Node);
      const escape = event instanceof KeyboardEvent && event.key === "Escape";
      if (outside || escape) {
        menu.open = false;
        if (escape) menu.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary className="inline-flex h-9 max-w-[calc(100vw-2rem)] cursor-pointer list-none items-center gap-1 rounded-md border px-3 text-sm font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
        <span className="truncate">{label}</span>
        {count > 0 ? (
          <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
            {count}
          </span>
        ) : null}
        <span aria-hidden="true">▾</span>
      </summary>
      <fieldset
        className={`absolute z-20 mt-1 grid max-h-72 gap-1 overflow-auto rounded-md border bg-background p-2 shadow-md ${wide ? "w-[min(20rem,calc(100vw-2rem))]" : "min-w-48"}`}
      >
        <legend className="sr-only">{label}</legend>
        {children}
      </fieldset>
    </details>
  );
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      {label}
    </label>
  );
}
