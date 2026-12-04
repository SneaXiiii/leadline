import { z } from "zod";
import { LIST_TYPES } from "./lists.ts";

export const FIELD_TYPES = ["text", "number", "date", "picklist", "boolean"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  picklist: "Picklist",
  boolean: "Yes / no",
};

/** What forms, lists and the services need to know about a custom field. */
export interface FieldDefinitionInfo {
  key: string;
  label: string;
  type: FieldType;
  options: string[];
  required: boolean;
}

const options = z
  .array(z.string().trim().min(1).max(100, { error: "Keep each choice under 100 characters." }))
  .max(100, { error: "Use at most 100 choices." })
  .refine((list) => new Set(list.map((o) => o.toLowerCase())).size === list.length, {
    error: "Each choice must be different.",
  });

export const fieldDefinitionCreate = z
  .object({
    recordType: z.enum(LIST_TYPES),
    label: z
      .string()
      .trim()
      .min(1, { error: "Give the field a name." })
      .max(60, { error: "Keep the name under 60 characters." }),
    type: z.enum(FIELD_TYPES),
    options: options.default([]),
    required: z.boolean().default(false),
  })
  .refine((f) => f.type !== "picklist" || f.options.length > 0, {
    error: "Add at least one choice.",
    path: ["options"],
  });
export type FieldDefinitionCreate = z.input<typeof fieldDefinitionCreate>;

/** The type and key never change once a field exists: values are stored under the key. */
export const fieldDefinitionUpdate = z.object({
  id: z.uuid(),
  version: z.number().int().positive().optional(),
  label: z.string().trim().min(1, { error: "Give the field a name." }).max(60).optional(),
  options: options.optional(),
  required: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});

export const fieldDefinitionArchive = z.object({ id: z.uuid() });
export const fieldDefinitionList = z.object({ type: z.enum(LIST_TYPES) });

/** Custom values as sent by a form or an import: key -> value; null or "" clears one. */
export const customFieldsInput = z.record(z.string().max(63), z.unknown());

/** "Budget band (PKR)" -> "budget_band_pkr": the key values are stored under. */
export function fieldKeyFromLabel(label: string): string {
  const key = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (!key) return "field";
  return /^[a-z]/.test(key) ? key : `f_${key}`.slice(0, 40);
}

export interface CustomFieldIssue {
  key: string;
  message: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** One value checked against its field: the value to store, or the problem with it. */
function cleanValue(
  def: FieldDefinitionInfo,
  value: unknown,
): { ok: true; value: unknown } | { ok: false; message: string } {
  switch (def.type) {
    case "text": {
      if (typeof value !== "string") return { ok: false, message: "Enter text." };
      const text = value.trim();
      return text.length > 1000
        ? { ok: false, message: "Use at most 1000 characters." }
        : { ok: true, value: text };
    }
    case "number": {
      const number =
        typeof value === "number"
          ? value
          : typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.replaceAll(",", "").trim())
            ? Number(value.replaceAll(",", "").trim())
            : Number.NaN;
      return Number.isFinite(number)
        ? { ok: true, value: number }
        : { ok: false, message: "Enter a number." };
    }
    case "date":
      return typeof value === "string" && isRealDate(value.trim())
        ? { ok: true, value: value.trim() }
        : { ok: false, message: "Use a date like 2027-01-31." };
    case "picklist": {
      const choice =
        typeof value === "string"
          ? def.options.find((o) => o.toLowerCase() === value.trim().toLowerCase())
          : undefined;
      return choice !== undefined
        ? { ok: true, value: choice }
        : { ok: false, message: `Choose one of: ${def.options.join(", ")}.` };
    }
    case "boolean":
      if (typeof value === "boolean") return { ok: true, value };
      if (value === "true" || value === "false") return { ok: true, value: value === "true" };
      return { ok: false, message: "Choose yes or no." };
  }
}

const isBlank = (value: unknown) =>
  value === null || value === undefined || (typeof value === "string" && value.trim() === "");

/**
 * Checks custom values against the record type's fields and merges them into `existing`. Blank
 * values clear a field; unknown keys, wrong types, choices not in a picklist and blank required
 * fields are issues. `creating` also requires every required field to have a value.
 */
export function cleanCustomFields(
  defs: readonly FieldDefinitionInfo[],
  input: Record<string, unknown> | undefined,
  existing: Record<string, unknown>,
  creating: boolean,
): { values: Record<string, unknown>; issues: CustomFieldIssue[] } {
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const values = new Map(Object.entries(existing));
  const issues: CustomFieldIssue[] = [];
  for (const [key, raw] of Object.entries(input ?? {})) {
    const def = byKey.get(key);
    if (!def) {
      issues.push({ key, message: "There's no such field." });
      continue;
    }
    if (isBlank(raw)) {
      if (def.required) issues.push({ key, message: `Enter ${def.label}.` });
      values.delete(key);
      continue;
    }
    const result = cleanValue(def, raw);
    if (result.ok) values.set(key, result.value);
    else issues.push({ key, message: result.message });
  }
  if (creating) {
    for (const def of defs) {
      if (def.required && isBlank(values.get(def.key)) && !issues.some((i) => i.key === def.key)) {
        issues.push({ key: def.key, message: `Enter ${def.label}.` });
      }
    }
  }
  return { values: Object.fromEntries(values), issues };
}
