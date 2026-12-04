import type { ListType } from "@leadline/core/schemas";

const LIST_PATHS: Record<ListType, string> = {
  contact: "/contacts",
  account: "/companies",
  lead: "/leads",
  deal: "/deals",
  case: "/cases",
};

/** The list page for a record type. */
export function listPath(type: ListType): string {
  return LIST_PATHS[type];
}

/** The detail page for one record. */
export function recordPath(type: ListType, id: string): string {
  return `${LIST_PATHS[type]}/${id}`;
}
