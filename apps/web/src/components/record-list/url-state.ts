import type { ListType } from "@leadline/core/schemas";

/** Query-string keys the list uses itself; every other key is a filter. */
const RESERVED = new Set(["q", "sort", "cols", "view"]);

export interface ListState {
  q: string;
  sort: { field: string; dir: "asc" | "desc" } | undefined;
  filters: Record<string, string[]>;
  /** Visible column ids, or undefined for the list's defaults. */
  cols: string[] | undefined;
}

/** Reads a list's state from the URL (`?q=…&stage=lead,prospect&sort=name.asc&cols=name,email`). */
export function readListState(params: URLSearchParams): ListState {
  const [field, dir] = (params.get("sort") ?? "").split(".");
  const filters: Record<string, string[]> = {};
  for (const [key, value] of params) {
    if (!RESERVED.has(key) && value) filters[key] = value.split(",").filter(Boolean);
  }
  const cols = params.get("cols");
  return {
    q: params.get("q") ?? "",
    sort: field && (dir === "asc" || dir === "desc") ? { field, dir } : undefined,
    filters,
    cols: cols ? cols.split(",").filter(Boolean) : undefined,
  };
}

/** The query string for a list state. Empty parts are left out. */
export function writeListState(state: ListState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  for (const [key, values] of Object.entries(state.filters)) {
    if (values.length) params.set(key, values.join(","));
  }
  if (state.sort) params.set("sort", `${state.sort.field}.${state.sort.dir}`);
  if (state.cols) params.set("cols", state.cols.join(","));
  return params.toString();
}

export function listPath(type: ListType): string {
  return {
    contact: "/contacts",
    account: "/companies",
    lead: "/leads",
    deal: "/deals",
    case: "/cases",
  }[type];
}
