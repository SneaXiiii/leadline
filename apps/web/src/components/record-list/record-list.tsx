"use client";

import type { ListQuery, ListType } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Input } from "@leadline/ui/input";
import { Skeleton } from "@leadline/ui/skeleton";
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
import Link from "next/link";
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
import { QUICK_ADD_SHORTCUT, useQuickAdd } from "@/components/record-form/quick-add.tsx";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";
import {
  LIST_DEFINITIONS,
  withCustomColumns,
  type ListDefinition,
  type ListRow,
} from "./definitions.ts";
import { Check, Menu } from "./menu.tsx";
import { AssignList } from "./assign-list.tsx";
import { ExportList } from "./export-list.tsx";
import { SavedViews, type ViewRef } from "./saved-views.tsx";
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
              {column.link ? (
                <Link
                  href={recordPath(definition.type, info.row.original.id)}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {info.getValue() || "(no name)"}
                </Link>
              ) : (
                info.getValue()
              )}
              {flag ? (
                <span className="ml-2 rounded border border-destructive px-1.5 py-0.5 text-xs text-destructive">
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

interface UrlState {
  list: ListState;
  /** The saved view that is open, until the list is changed. */
  view: string | null;
}

/** Keeps the list's state in the URL, so views can be bookmarked, shared and saved. */
function useListState() {
  const pathname = usePathname();
  const params = useSearchParams();
  const urlState = useMemo<UrlState>(
    () => ({
      list: readListState(new URLSearchParams(params.toString())),
      view: params.get("view"),
    }),
    [params],
  );
  // Show a change at once; useSearchParams catches up in a transition.
  const [current, setOptimistic] = useOptimistic(urlState);
  const [, startTransition] = useTransition();
  const go = useCallback(
    (next: UrlState) => {
      startTransition(() => {
        setOptimistic(next);
        const query = new URLSearchParams(writeListState(next.list));
        if (next.view) query.set("view", next.view);
        const search = query.toString();
        // The History API updates the URL without re-rendering the page on the server
        // (Next.js keeps useSearchParams in sync), so only the list query runs.
        window.history.replaceState(null, "", search ? `${pathname}?${search}` : pathname);
      });
    },
    [pathname, setOptimistic],
  );
  // Any change to the list leaves the saved view it came from.
  const setState = useCallback(
    (list: ListState) => {
      go({ list, view: null });
    },
    [go],
  );
  const openView = useCallback(
    (view: ViewRef) => {
      go({ list: readListState(new URLSearchParams(view.query)), view: view.id });
    },
    [go],
  );
  return { state: current.list, viewId: current.view, setState, openView };
}

/** A server-filtered, virtualized list of records with search, filters, sort and columns. */
export function RecordList({
  type,
  canExport = false,
  canAssign = false,
  canImport = false,
}: {
  type: ListType;
  canExport?: boolean;
  canAssign?: boolean;
  /** Offer "Import a sheet" when the list is empty (contacts and leads). */
  canImport?: boolean;
}) {
  const { state, viewId, setState, openView } = useListState();
  const trpc = useTRPC();
  // Custom fields (task 2.8) are extra columns, off until someone picks them.
  const fieldDefs = useQuery(trpc.fields.list.queryOptions({ type }));
  const definition = useMemo(
    () => withCustomColumns(LIST_DEFINITIONS[type], fieldDefs.data ?? []),
    [type, fieldDefs.data],
  );
  const columns = useMemo(() => buildColumns(definition), [definition]);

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
    columns,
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
        views={
          <>
            <SavedViews
              type={type}
              currentQuery={writeListState(state)}
              viewId={viewId}
              onOpen={openView}
            />
            {canAssign ? (
              <AssignList
                view={{ type, filters: state.filters, ...(state.q ? { q: state.q } : {}) }}
                noun={definition.noun[1]}
                total={total}
              />
            ) : null}
            {canExport ? (
              <ExportList
                view={{
                  type,
                  filters: state.filters,
                  ...(state.q ? { q: state.q } : {}),
                  ...(state.sort ? { sort: state.sort } : {}),
                }}
                noun={definition.noun[1]}
                columns={table.getAllLeafColumns().map((c) => ({
                  id: c.id,
                  header: definition.columns.find((d) => d.id === c.id)?.header ?? c.id,
                  visible: c.getIsVisible(),
                }))}
              />
            ) : null}
          </>
        }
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
        loading={list.isPending}
        empty={
          isFiltered(state) ? (
            <>
              No {definition.noun[1]} match. Try a different search or{" "}
              <button
                type="button"
                className="rounded underline underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => {
                  setState({ ...state, q: "", filters: {} });
                }}
              >
                clear the filters
              </button>
              .
            </>
          ) : (
            <EmptyList type={type} noun={definition.noun} canImport={canImport} />
          )
        }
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
  loading,
  empty,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
}: {
  table: Table;
  definition: ListDefinition;
  state: ListState;
  setState: (next: ListState) => void;
  total: number;
  loading: boolean;
  /** What to say when there are no rows: how to add some, or how to widen the search. */
  empty: React.ReactNode;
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
          {loading
            ? SKELETON_ROWS.map((n) => (
                <tr key={n} aria-hidden="true" className="border-t">
                  {visibleColumns.map((column) => (
                    <td key={column.id} className="px-3 py-2">
                      <Skeleton className="h-4 w-24 max-w-full" />
                    </td>
                  ))}
                </tr>
              ))
            : null}
          {!loading && rows.length === 0 ? (
            <tr>
              <td
                colSpan={visibleColumns.length}
                className="px-3 py-8 text-center text-muted-foreground"
              >
                {empty}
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
  views,
}: {
  definition: ListDefinition;
  state: ListState;
  setState: (next: ListState) => void;
  filters: { key: string; label: string; options: { value: string; label: string }[] }[];
  columns: { id: string; header: string; visible: boolean; toggle: (visible: boolean) => void }[];
  views: React.ReactNode;
}) {
  const searchId = useId();
  const [search, setSearch] = useState(state.q);
  // When the search changes from outside (a saved view opened), show it in the box.
  const [shownQ, setShownQ] = useState(state.q);
  if (state.q !== shownQ) {
    setShownQ(state.q);
    if (search.trim() !== state.q) setSearch(state.q);
  }
  // Typing updates the URL (and the query) after a short pause.
  useEffect(() => {
    if (search.trim() === state.q) return;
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
      {views}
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

const SKELETON_ROWS = [1, 2, 3, 4, 5, 6];

function isFiltered(state: ListState): boolean {
  return state.q !== "" || Object.values(state.filters).some((values) => values.length > 0);
}

/** A list with nothing in it yet: say how to add the first record. */
function EmptyList({
  type,
  noun,
  canImport,
}: {
  type: ListType;
  noun: [string, string];
  canImport: boolean;
}) {
  const { open } = useQuickAdd();
  return (
    <div className="flex flex-col items-center gap-3">
      <p>
        No {noun[1]} yet.{" "}
        {canImport
          ? `Add one, or import a spreadsheet of ${noun[1]}.`
          : `Add the first ${noun[0]} to get started.`}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          size="sm"
          aria-keyshortcuts={QUICK_ADD_SHORTCUT}
          onClick={() => {
            open(type);
          }}
        >
          Add a {noun[0]}
        </Button>
        {canImport ? (
          <Button asChild size="sm" variant="outline">
            <Link href="/imports/new">Import a sheet</Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
