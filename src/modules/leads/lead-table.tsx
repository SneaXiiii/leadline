"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { button, errorText, inputClass, muted, quietButton } from "@/lib/ui";
import { deleteViewAction, saveViewAction } from "./actions";
import type { LeadFilterOptions, LeadQuery, SavedView, SortKey } from "./list";

/** A lead as it arrives from the API: dates are ISO strings. */
export interface ClientLead {
  id: string;
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  ownerId: string | null;
  ownerName: string | null;
  lastContactedAt: string | null;
  createdAt: string;
  custom: Record<string, unknown>;
  review: { phone?: { raw: string; problem: string }; email?: { raw: string; problem: string } };
}

interface ColumnInfo {
  id: string;
  label: string;
  width: number;
  sort?: SortKey;
}

const CORE_COLUMNS: ColumnInfo[] = [
  { id: "name", label: "Name", width: 200, sort: "name" },
  { id: "company", label: "Company", width: 180, sort: "company" },
  { id: "phone", label: "Phone", width: 160 },
  { id: "email", label: "Email", width: 230 },
  { id: "status", label: "Status", width: 130, sort: "status" },
  { id: "owner", label: "Owner", width: 140 },
  { id: "lastContacted", label: "Last contacted", width: 140, sort: "lastContacted" },
  { id: "created", label: "Added", width: 120, sort: "created" },
];
export const DEFAULT_COLUMNS = [
  "name",
  "company",
  "phone",
  "email",
  "status",
  "owner",
  "lastContacted",
];

const PAGE_SIZE = 100;
const ROW_HEIGHT = 40;
const UNASSIGNED = "none";
const customColumnId = (field: string) => `custom:${field}`;

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const formatDay = (iso: string | null) => (iso ? day.format(new Date(iso)) : "");

function toParams(query: LeadQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  for (const status of query.status) params.append("status", status);
  for (const owner of query.owner) params.append("owner", owner);
  if (query.review) params.set("review", "1");
  if (query.sourceId) params.set("sourceId", query.sourceId);
  params.set("sort", query.sort);
  params.set("dir", query.dir);
  return params;
}

function ReviewMark({ problem }: { problem: { raw: string; problem: string } }) {
  return (
    <span
      className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
      title={`${problem.problem}. Needs review.`}
    >
      {problem.raw}
    </span>
  );
}

function cellContent(columnId: string, lead: ClientLead) {
  switch (columnId) {
    case "name":
      return (
        <Link href={`/leads/${lead.id}`} className="font-medium hover:underline" dir="auto">
          {lead.name || lead.company || lead.email || lead.phone || "(no name)"}
        </Link>
      );
    case "company":
      return <span dir="auto">{lead.company}</span>;
    case "phone":
      return lead.review.phone ? <ReviewMark problem={lead.review.phone} /> : lead.phone;
    case "email":
      return lead.review.email ? <ReviewMark problem={lead.review.email} /> : lead.email;
    case "status":
      return lead.status;
    case "owner":
      return lead.ownerName ?? <span className={muted}>Unassigned</span>;
    case "lastContacted":
      return formatDay(lead.lastContactedAt);
    case "created":
      return formatDay(lead.createdAt);
    default: {
      const value = lead.custom[columnId.slice("custom:".length)];
      return <span dir="auto">{value == null ? "" : String(value)}</span>;
    }
  }
}

/** A dropdown of checkboxes, for filters with several choices and for the column picker. */
function CheckMenu({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <details className="relative">
      <summary className={`${button} cursor-pointer list-none select-none`}>
        {label}
        {selected.length > 0 && <span className="ml-1 text-xs">({selected.length})</span>}
      </summary>
      <fieldset
        aria-label={label}
        className="absolute z-20 mt-1 max-h-72 w-60 overflow-auto rounded-md border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
      >
        {options.length === 0 && <p className={`p-1 text-xs ${muted}`}>Nothing to pick yet.</p>}
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 rounded p-1 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(option.value)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, option.value]
                    : selected.filter((value) => value !== option.value),
                )
              }
            />
            <span dir="auto">{option.label}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

/**
 * The lead list. Rows are drawn only for the part of the list on screen, and fetched from the
 * server a page at a time as the user scrolls; searching, filtering and sorting all happen in
 * the database.
 */
export function LeadTable({
  initialQuery,
  initialPage,
  options,
  initialViews,
}: {
  initialQuery: LeadQuery;
  initialPage: { total: number; rows: ClientLead[] };
  options: LeadFilterOptions;
  initialViews: SavedView[];
}) {
  "use no memo"; // TanStack Table and Virtual keep their own mutable state.

  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.q);
  const [total, setTotal] = useState(initialPage.total);
  const [pages, setPages] = useState(() => new Map([[0, initialPage.rows]]));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [visible, setVisible] = useState(DEFAULT_COLUMNS);
  const [views, setViews] = useState(initialViews);
  const [viewId, setViewId] = useState("");
  const [naming, setNaming] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  // Bumped on every new query, so answers to an old query are thrown away.
  const generation = useRef(0);
  const inflight = useRef(new Set<number>());
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestQuery = useRef(initialQuery);

  const allColumns = useMemo<ColumnInfo[]>(
    () => [
      ...CORE_COLUMNS,
      ...options.customFields.map((field) => ({
        id: customColumnId(field),
        label: field,
        width: 160,
      })),
    ],
    [options.customFields],
  );

  async function loadPage(pageIndex: number, forQuery: LeadQuery, forGeneration: number) {
    if (inflight.current.has(pageIndex)) return;
    inflight.current.add(pageIndex);
    try {
      const params = toParams(forQuery);
      params.set("offset", String(pageIndex * PAGE_SIZE));
      params.set("limit", String(PAGE_SIZE));
      const response = await fetch(`/api/leads?${params}`, { cache: "no-store" });
      if (generation.current !== forGeneration) return;
      if (!response.ok) {
        setError("The list couldn't be loaded. Please try again.");
        return;
      }
      const page = (await response.json()) as { total: number; rows: ClientLead[] };
      if (generation.current !== forGeneration) return;
      setError(undefined);
      setTotal(page.total);
      setPages((current) => new Map(current).set(pageIndex, page.rows));
    } catch {
      if (generation.current === forGeneration) {
        setError("The list couldn't be loaded. Check your connection.");
      }
    } finally {
      if (generation.current === forGeneration) {
        inflight.current.delete(pageIndex);
        if (pageIndex === 0) setLoading(false);
      }
    }
  }

  /** Starts the list over with a new search, filter or sort. */
  function applyQuery(next: LeadQuery) {
    generation.current++;
    inflight.current = new Set();
    latestQuery.current = next;
    setQuery(next);
    setPages(new Map());
    setLoading(true);
    scroller.current?.scrollTo({ top: 0 });
    window.history.replaceState(null, "", `/leads?${toParams(next)}`);
    void loadPage(0, next, generation.current);
  }

  function onSearch(text: string) {
    setSearch(text);
    clearTimeout(searchTimer.current);
    // Waits for a pause in typing before asking the server.
    searchTimer.current = setTimeout(() => {
      if (text.trim() !== latestQuery.current.q) {
        applyQuery({ ...latestQuery.current, q: text.trim() });
      }
    }, 250);
  }

  function sortBy(key: SortKey) {
    const dir =
      query.sort === key
        ? query.dir === "asc"
          ? "desc"
          : "asc"
        : key === "created"
          ? "desc"
          : "asc";
    applyQuery({ ...query, sort: key, dir });
  }

  // eslint-disable-next-line react-hooks/incompatible-library -- this component opts out of the compiler above
  const virtualizer = useVirtualizer({
    count: total,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    // Fetches whichever pages the rows now on screen belong to.
    onChange: (instance) => {
      const items = instance.getVirtualItems();
      if (items.length === 0) return;
      const first = Math.floor(items[0].index / PAGE_SIZE);
      const last = Math.floor(items[items.length - 1].index / PAGE_SIZE);
      for (let pageIndex = first; pageIndex <= last; pageIndex++) {
        if (!pages.has(pageIndex))
          void loadPage(pageIndex, latestQuery.current, generation.current);
      }
    },
  });
  const virtualRows = virtualizer.getVirtualItems();

  // The table only ever holds the rows on screen; a row that hasn't arrived yet is null.
  const windowRows = useMemo(
    () =>
      virtualRows.map(
        (item) => pages.get(Math.floor(item.index / PAGE_SIZE))?.[item.index % PAGE_SIZE] ?? null,
      ),
    [virtualRows, pages],
  );
  const columnDefs = useMemo<ColumnDef<ClientLead | null>[]>(
    () =>
      allColumns.map((column) => ({
        id: column.id,
        header: column.label,
        size: column.width,
        cell: ({ row }) => (row.original ? cellContent(column.id, row.original) : null),
      })),
    [allColumns],
  );
  const columnVisibility = useMemo<VisibilityState>(
    () => Object.fromEntries(allColumns.map((column) => [column.id, visible.includes(column.id)])),
    [allColumns, visible],
  );
  const table = useReactTable({
    data: windowRows,
    columns: columnDefs,
    state: { columnVisibility, columnOrder: visible },
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualFiltering: true,
    manualPagination: true,
  });
  const headers = table.getHeaderGroups()[0].headers;
  const rows = table.getRowModel().rows;
  const gridTemplate = headers.map((header) => `${header.getSize()}px`).join(" ");
  const gridWidth = headers.reduce((sum, header) => sum + header.getSize(), 0);
  const infoFor = (id: string) => allColumns.find((column) => column.id === id);

  function applyView(id: string) {
    setViewId(id);
    setNaming(false);
    const view = views.find((candidate) => candidate.id === id);
    if (!view) return;
    const known = view.config.columns.filter((column) => infoFor(column));
    setVisible(known.length > 0 ? known : DEFAULT_COLUMNS);
    setSearch(view.config.query.q);
    applyQuery(view.config.query);
  }

  async function saveView(formData: FormData) {
    const name = String(formData.get("name") ?? "");
    const result = await saveViewAction({ name, config: { query, columns: visible } });
    if ("error" in result) return setError(result.error);
    setError(undefined);
    setViews((current) =>
      [...current.filter((view) => view.id !== result.view.id), result.view].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
    setViewId(result.view.id);
    setNaming(false);
  }

  async function deleteView() {
    const result = await deleteViewAction(viewId);
    if (result.error) return setError(result.error);
    setViews((current) => current.filter((view) => view.id !== viewId));
    setViewId("");
  }

  const filtered =
    query.q !== "" ||
    query.status.length > 0 ||
    query.owner.length > 0 ||
    query.review ||
    query.sourceId !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search name, company, email or phone"
          aria-label="Search leads"
          className={`${inputClass} w-72`}
        />
        <CheckMenu
          label="Status"
          options={options.statuses.map((status) => ({ value: status, label: status }))}
          selected={query.status}
          onChange={(status) => applyQuery({ ...query, status })}
        />
        <CheckMenu
          label="Owner"
          options={[
            { value: UNASSIGNED, label: "Unassigned" },
            ...options.owners.map((owner) => ({ value: owner.id, label: owner.name })),
          ]}
          selected={query.owner}
          onChange={(owner) => applyQuery({ ...query, owner })}
        />
        {options.sources.length > 0 && (
          <select
            aria-label="Source"
            value={query.sourceId ?? ""}
            onChange={(event) => applyQuery({ ...query, sourceId: event.target.value || null })}
            className={`${inputClass} max-w-52 py-1.5`}
          >
            <option value="">Any source</option>
            {options.sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={query.review}
            onChange={(event) => applyQuery({ ...query, review: event.target.checked })}
          />
          Needs review
        </label>
        {filtered && (
          <button
            type="button"
            className={quietButton}
            onClick={() => {
              setSearch("");
              setViewId("");
              applyQuery({ ...query, q: "", status: [], owner: [], review: false, sourceId: null });
            }}
          >
            Clear filters
          </button>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <CheckMenu
            label="Columns"
            options={allColumns.map((column) => ({ value: column.id, label: column.label }))}
            selected={visible}
            onChange={(next) => setVisible(next.length > 0 ? next : ["name"])}
          />
          <select
            aria-label="Saved view"
            value={viewId}
            onChange={(event) => applyView(event.target.value)}
            className={`${inputClass} max-w-48 py-1.5`}
          >
            <option value="">{views.length > 0 ? "Saved views" : "No saved views"}</option>
            {views.map((view) => (
              <option key={view.id} value={view.id}>
                {view.name}
              </option>
            ))}
          </select>
          {naming ? (
            <form action={saveView} className="flex items-center gap-2">
              <input
                name="name"
                required
                maxLength={60}
                autoFocus
                aria-label="View name"
                placeholder="View name"
                defaultValue={views.find((view) => view.id === viewId)?.name ?? ""}
                className={`${inputClass} w-40 py-1.5`}
              />
              <button type="submit" className={button}>
                Save
              </button>
              <button type="button" className={quietButton} onClick={() => setNaming(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button type="button" className={button} onClick={() => setNaming(true)}>
              Save view
            </button>
          )}
          {viewId && !naming && (
            <button type="button" className={quietButton} onClick={() => void deleteView()}>
              Delete view
            </button>
          )}
        </div>
      </div>

      <p className={`text-sm ${muted}`} role="status" aria-live="polite">
        <span data-testid="lead-count">
          {total.toLocaleString("en")} {total === 1 ? "lead" : "leads"}
        </span>
        {filtered ? " match" : ""}
        {loading ? " · Loading…" : ""}
      </p>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}

      <div
        ref={scroller}
        role="table"
        aria-label="Leads"
        aria-rowcount={total + 1}
        data-testid="lead-scroller"
        className="min-h-0 flex-1 overflow-auto rounded-md border border-zinc-200 dark:border-zinc-800"
      >
        <div style={{ width: gridWidth, minWidth: "100%" }}>
          <div
            role="row"
            aria-rowindex={1}
            className="sticky top-0 z-10 grid border-b border-zinc-200 bg-zinc-50 text-xs font-medium dark:border-zinc-800 dark:bg-zinc-900"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            {headers.map((header) => {
              const info = infoFor(header.column.id);
              const sorted = info?.sort && query.sort === info.sort ? query.dir : undefined;
              return (
                <div
                  key={header.id}
                  role="columnheader"
                  aria-sort={
                    sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined
                  }
                  className="truncate px-3 py-2"
                >
                  {info?.sort ? (
                    <button
                      type="button"
                      className="hover:underline"
                      onClick={() => sortBy(info.sort!)}
                      title={`Sort by ${info.label.toLowerCase()}`}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {sorted ? (sorted === "asc" ? " ▲" : " ▼") : ""}
                    </button>
                  ) : (
                    <span dir="auto">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <div role="rowgroup" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {rows.map((row, i) => {
              const item = virtualRows[i];
              if (!item) return null;
              return (
                <div
                  key={item.key}
                  role="row"
                  aria-rowindex={item.index + 2}
                  data-loaded={row.original ? "true" : "false"}
                  className="absolute left-0 grid w-full items-center border-b border-zinc-100 text-sm hover:bg-zinc-50 dark:border-zinc-900 dark:hover:bg-zinc-900"
                  style={{
                    gridTemplateColumns: gridTemplate,
                    height: item.size,
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <div key={cell.id} role="cell" className="truncate px-3">
                      {row.original ? (
                        flexRender(cell.column.columnDef.cell, cell.getContext())
                      ) : (
                        <span className="inline-block h-3 w-2/3 rounded bg-zinc-100 dark:bg-zinc-800" />
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          {total === 0 && !loading && (
            <p className={`p-6 text-center text-sm ${muted}`}>
              {filtered ? "No leads match. Try a different search or filter." : "No leads yet."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
