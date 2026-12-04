/** Display formats shared by lists and detail pages. */

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });

/** "lifecycle_stage" -> "Lifecycle stage". */
export function labelOf(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "";
}

/** A date (or ISO date string) as "4 Dec 2026"; blank if missing or unreadable. */
export function formatDate(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  const parsed =
    value instanceof Date ? value : new Date(typeof value === "string" ? value : Number.NaN);
  return Number.isNaN(parsed.getTime()) ? "" : dateFormat.format(parsed);
}

/** Integer minor units plus a currency code as money: 25000000, "PKR" -> "Rs 250,000". */
export function formatMoney(minor: number | null | undefined, currency = "PKR"): string {
  if (typeof minor !== "number") return "";
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

/** "PK" -> "Pakistan"; blank stays blank. */
export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  try {
    return regionNames.of(code) ?? code;
  } catch {
    // Not a region code Intl knows: show it as stored.
    return code;
  }
}
