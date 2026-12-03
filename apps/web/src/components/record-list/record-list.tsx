"use client";

import type { ListQuery, ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Input } from "@leadline/ui/input";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  columnVisibilityFeature,
  createColumnHelper,
  tableFeatures,
  useTable,
  type ColumnVisibilityState,
  type Updater,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { usePathname, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { useTRPC } from "@/trpc/client.tsx";
import { LIST_DEFINITIONS, type ListDefinition, type ListRow } from "./definitions.ts";
import { readListState, writeListState, type ListState } from "./url-state.ts";

const features = tableFeatures({ columnVisibilityFeature });
const helper = createColumnHelper<typeof features, ListRow>();
const NO_ROWS: ListRow[] = [];
const PAGE_SIZE = 100;
const ROW_HEIGHT = 41;

function buildColumns(definition: ListDefinition) {
  return helper.columns(
    definition.columns.map((column) =>
      helper.accessor((row) => column.render(row), {
        id: column.id,
        header: column.header,
        cell: (info) => {
          const flag = column.flag?.(info.row.original);
          return (
            <>
              {info.getValue()}
              {flag ? (
                <span className="ml-2 rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">
                  {flag}
                </span>
              ) : null}
            </>
          );
        },
      }),
    ),
  );
}
const COLUMNS = Object.fromEntries(
  Object.values(LIST_DEFINITIONS).map((d) => [d.type, buildColumns(d)]),
) as Record<ListType, ReturnType<typeof buildColumns>>;

/** Keeps the list's state in the URL, so views can be bookmarked, shared and saved. */
function useListState(): [ListState, (next: ListState) => void] {
  const pathname = usePathname();
  const params = useSearchParams();
  const urlState = useMemo(() => readListState(new URLSearchParams(params.toString())), [params]);
  // Show a change at once; useSearchParams catches up in a transition.
  const [state, setOptimistic] = useOptimistic(urlState);
  const [, startTransition] = useTransition();
  const setState = useCallback(
    (next: ListState) => {
      startTransition(() => {
        setOptimistic(next);
        const query = writeListState(next);
        // The History API updates the URL without re-rendering the page on the server
        // (Next.js keeps useSearchParams in sync), so only the list query runs.
        window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
      });
    },
    [pathname, setOptimistic],
  );
  return [state, setState];
}

/** A server-filtered, virtualized list of records with search, filters, sort and columns. */
export function RecordList({ type }: { type: ListType }) {
  const definition = LIST_DEFINITIONS[type];
  const [state, setState] = useListState();
  const trpc = useTRPC();

  const options = useQuery(trpc.records.listOptions.queryOptions({ type }));
  const input: Omit<ListQuery, "cursor"> = {
    type,
    limit: PAGE_SIZE,
    filters: state.filters,
    ...(state.q ? { q: state.q } : {}),
    ...(state.sort ? { sort: state.sort } : {}),
  };
  const list = useInfiniteQuery(
    trpc.records.list.infiniteQueryOptions(input, {
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      placeholderData: keepPreviousData,
    }),
  );
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.rows) ?? NO_ROWS, [list.data]);
  const total = list.data?.pages[0]?.total ?? null;

  const visibleIds = state.cols ?? definition.defaultColumns;
  const columnVisibility = useMemo(
    () => Object.fromEntries(definition.columns.map((c) => [c.id, visibleIds.includes(c.id)])),
    [definition, visibleIds],
  );
  const onColumnVisibilityChange = (updater: Updater<ColumnVisibilityState>) => {
    const next = typeof updater === "function" ? updater(columnVisibility) : updater;
    const cols = definition.columns.filter((c) => next[c.id] !== false).map((c) => c.id);
    if (cols.length === 0) return; // always keep one column
    const isDefault = cols.join() === definition.defaultColumns.join();
    setState({ ...state, cols: isDefault ? undefined : cols });
  };

  const table = useTable({
    features,
    columns: COLUMNS[type],
    data: rows,
    getRowId: (row) => row.id,
    state: { columnVisibility },
    onColumnVisibilityChange,
  });

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        definition={definition}
        state={state}
        setState={setState}
        filters={options.data?.filters ?? []}
        columns={table.getAllLeafColumns().map((c) => ({
          id: c.id,
          header: definition.columns.find((d) => d.id === c.id)?.header ?? c.id,
          visible: c.getIsVisible(),
          toggle: (visible: boolean) => {
            c.toggleVisibility(visible);
          },
        }))}
      />
      <p className="text-sm text-muted-foreground" aria-live="polite" data-testid="list-count">
        {total === null
          ? "Loading…"
          : `${total.toLocaleString("en-US")} ${definition.noun[total === 1 ? 0 : 1]}`}
      </p>
      {list.error ? <Alert tone="error">{list.error.message}</Alert> : null}
      <VirtualTable
        table={table}
        definition={definition}
        state={state}
        setState={setState}
        total={total ?? rows.length}
        hasNextPage={list.hasNextPage}
        isFetchingNextPage={list.isFetchingNextPage}
        fetchNextPage={() => void list.fetchNextPage()}
      />
    </div>
  );
}

type Table = ReturnType<typeof useTable<typeof features, ListRow>>;

function VirtualTable({
  table,
  definition,
  state,
  setState,
  total,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
}: {
  table: Table;
  definition: ListDefinition;
  state: ListState;
  setState: (next: ListState) => void;
  total: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = table.getRowModel().rows;
  // TanStack Virtual returns fresh functions each render; the React Compiler can't memoize it.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? 0;

  // Load the next page before the reader reaches the end of what's loaded.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && lastIndex >= rows.length - 25) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, lastIndex, rows.length, fetchNextPage]);

  const visibleColumns = table.getVisibleLeafColumns();
  const paddingTop = items[0]?.start ?? 0;
  const paddingBottom = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0);

  // Without a sort in the URL the server uses the list's default; show and toggle that one.
  const activeSort = state.sort ?? definition.defaultSort;
  const sortBy = (field: string) => {
    const dir = activeSort.field === field && activeSort.dir === "asc" ? "desc" : "asc";
    setState({ ...state, sort: { field, dir } });
  };

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={definition.title}
      // Focusable so keyboard users can scroll the list.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="max-h-[calc(100dvh-18rem)] min-h-72 overflow-auto rounded-xl border focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <table className="w-full border-collapse text-sm" aria-rowcount={total + 1}>
        <thead className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--border)]">
          <tr aria-rowindex={1}>
            {visibleColumns.map((column) => {
              const def = definition.columns.find((c) => c.id === column.id);
              const sorted = def?.sort && activeSort.field === def.sort ? activeSort.dir : null;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={
                    sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined
                  }
                  className="px-3 py-2 text-left font-medium whitespace-nowrap"
                >
                  {def?.sort ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                      onClick={() => {
                        if (def.sort) sortBy(def.sort);
                      }}
                    >
                      {def.header}
                      <span aria-hidden="true" className="text-muted-foreground">
                        {sorted === "asc" ? "▲" : sorted === "desc" ? "▼" : "↕"}
                      </span>
                    </button>
                  ) : (
                    def?.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 ? (
            <tr aria-hidden="true">
              <td style={{ height: paddingTop }} colSpan={visibleColumns.length} />
            </tr>
          ) : null}
          {items.map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            return (
              <tr
                key={row.id}
                data-index={item.index}
                ref={virtualizer.measureElement}
                aria-rowindex={item.index + 2}
                className="border-t"
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="max-w-72 truncate px-3 py-2 whitespace-nowrap">
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            );
          })}
          {paddingBottom > 0 ? (
            <tr aria-hidden="true">
              <td style={{ height: paddingBottom }} colSpan={visibleColumns.length} />
            </tr>
          ) : null}
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={visibleColumns.length}
                className="px-3 py-8 text-center text-muted-foreground"
              >
                No {definition.noun[1]} match. Try a different search or clear the filters.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function Toolbar({
  definition,
  state,
  setState,
  filters,
  columns,
}: {
  definition: ListDefinition;
  state: ListState;
  setState: (next: ListState) => void;
  filters: { key: string; label: string; options: { value: string; label: string }[] }[];
  columns: { id: string; header: string; visible: boolean; toggle: (visible: boolean) => void }[];
}) {
  const searchId = useId();
  const [search, setSearch] = useState(state.q);
  // Typing updates the URL (and the query) after a short pause.
  useEffect(() => {
    if (search === state.q) return;
    const timer = setTimeout(() => {
      setState({ ...state, q: search.trim() });
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [search, state, setState]);

  const activeFilters = Object.values(state.filters).some((values) => values.length > 0);
  const toggleFilter = (key: string, value: string, on: boolean) => {
    const current = state.filters[key] ?? [];
    const values = on ? [...current, value] : current.filter((v) => v !== value);
    const nextFilters = Object.fromEntries(
      Object.entries({ ...state.filters, [key]: values }).filter(([, v]) => v.length > 0),
    );
    setState({ ...state, filters: nextFilters });
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid w-full gap-1 sm:w-72">
        <label htmlFor={searchId} className="text-sm font-medium">
          Search {definition.noun[1]}
        </label>
        <Input
          id={searchId}
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
      </div>
      {filters.map((filter) => (
        <Menu key={filter.key} label={filter.label} count={state.filters[filter.key]?.length ?? 0}>
          {filter.options.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to filter by yet.</p>
          ) : (
            filter.options.map((option) => (
              <Check
                key={option.value}
                label={option.label}
                checked={state.filters[filter.key]?.includes(option.value) ?? false}
                onChange={(on) => {
                  toggleFilter(filter.key, option.value, on);
                }}
              />
            ))
          )}
        </Menu>
      ))}
      <Menu label="Columns">
        {columns.map((column) => (
          <Check
            key={column.id}
            label={column.header}
            checked={column.visible}
            onChange={column.toggle}
          />
        ))}
      </Menu>
      {activeFilters || state.q ? (
        <Button
          variant="ghost"
          onClick={() => {
            setSearch("");
            setState({ ...state, q: "", filters: {} });
          }}
        >
          Clear search and filters
        </Button>
      ) : null}
    </div>
  );
}

/** A small disclosure menu (native <details>), so it works with keyboard and screen readers. */
function Menu({
  label,
  count = 0,
  children,
}: {
  label: string;
  count?: number;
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
      <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1 rounded-md border px-3 text-sm font-medium hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
        {label}
        {count > 0 ? (
          <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
            {count}
          </span>
        ) : null}
        <span aria-hidden="true">▾</span>
      </summary>
      <fieldset className="absolute z-20 mt-1 grid max-h-72 min-w-48 gap-1 overflow-auto rounded-md border bg-background p-2 shadow-md">
        <legend className="sr-only">{label}</legend>
        {children}
      </fieldset>
    </details>
  );
}

function Check({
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
