import { z } from "zod";
import { customFieldsInput } from "./custom-fields.ts";
import { LIST_TYPES } from "./lists.ts";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `Use at most ${max} characters.` });
/** Optional free text: blank becomes null. */
const optionalText = (max = 200) =>
  text(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();
const requiredText = (what: string, max = 200) => text(max).min(1, { error: `Enter ${what}.` });
const recordId = z.uuid({ error: "Choose a valid record." });
const optionalId = recordId.nullable().optional();
const version = z.number().int().positive().optional();
/**
 * The changed fields as the editor saw them when they opened the record (task 5.3): if any of
 * them has changed since, the save is refused instead of overwriting it.
 */
const expected = z.record(z.string().max(80), z.unknown()).optional();

export const LIFECYCLE_STAGES = ["lead", "prospect", "customer", "former_customer"] as const;
/** Statuses a person sets; "converted" only comes from converting the lead (task 2.9). */
export const LEAD_STATUSES = ["new", "contacted", "qualified", "unqualified"] as const;

const phone = { phone: optionalText(40), phoneCountry: optionalText(60) };

/** True for an IANA timezone the runtime knows (browsers and Node share the list). */
function isTimeZoneName(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const accountFields = z.object({
  name: requiredText("the company's name"),
  domain: optionalText(),
  website: optionalText(),
  industry: optionalText(),
  city: optionalText(),
  country: optionalText(60),
  ...phone,
  /** Values for the workspace's custom fields, by key (task 2.8). */
  customFields: customFieldsInput.optional(),
});
export const accountCreate = accountFields;
export const accountUpdate = accountFields.partial().extend({ id: recordId, version, expected });

const contactFields = z.object({
  firstName: text(100).default(""),
  lastName: text(100).default(""),
  email: optionalText(254),
  ...phone,
  title: optionalText(),
  accountId: optionalId,
  lifecycleStage: z.enum(LIFECYCLE_STAGES).optional(),
  /** IANA timezone for callbacks, e.g. "Asia/Dubai"; the workspace's when blank. */
  timezone: optionalText(60).refine((zone) => !zone || isTimeZoneName(zone), {
    error: "Choose a timezone such as Asia/Karachi.",
  }),
  /** Values for the workspace's custom fields, by key (task 2.8). */
  customFields: customFieldsInput.optional(),
});
export const contactCreate = contactFields.refine((c) => c.firstName !== "" || c.lastName !== "", {
  error: "Enter a first or last name.",
  path: ["firstName"],
});
// Updates take only the fields sent: no defaults, or a missing name would be blanked.
export const contactUpdate = contactFields.partial().extend({
  id: recordId,
  version,
  expected,
  firstName: text(100).optional(),
  lastName: text(100).optional(),
});

const leadFields = z.object({
  firstName: text(100).default(""),
  lastName: text(100).default(""),
  companyName: optionalText(),
  title: optionalText(),
  email: optionalText(254),
  ...phone,
  source: optionalText(),
  status: z.enum(LEAD_STATUSES).optional(),
  /** Values for the workspace's custom fields, by key (task 2.8). */
  customFields: customFieldsInput.optional(),
});
export const leadCreate = leadFields.refine(
  (l) => l.firstName !== "" || l.lastName !== "" || Boolean(l.companyName),
  { error: "Enter a name or a company.", path: ["firstName"] },
);
export const leadUpdate = leadFields.partial().extend({
  id: recordId,
  version,
  expected,
  firstName: text(100).optional(),
  lastName: text(100).optional(),
});

/**
 * One imported row's standard fields (task 4.6), checked with the same rules as the forms. The
 * name rule depends on whether the row becomes a new record, so the import checks it itself.
 */
export const leadImportRow = leadFields.omit({
  customFields: true,
  status: true,
  phoneCountry: true,
});
export const contactImportRow = contactFields
  .omit({ customFields: true, accountId: true, lifecycleStage: true, phoneCountry: true })
  .extend({ companyName: optionalText() });

const dealFields = z.object({
  name: requiredText("a name for the deal"),
  accountId: optionalId,
  contactId: optionalId,
  /** Defaults to the workspace's first pipeline. */
  pipelineId: recordId.optional(),
  /** Defaults to the pipeline's first stage. */
  stageId: recordId.optional(),
  /** Integer minor units (paisa, cents). */
  amountMinor: z
    .number()
    .int()
    .min(0, { error: "Amounts can't be negative." })
    .nullable()
    .optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, { error: "Use a 3-letter currency code, e.g. PKR." })
    .optional(),
  expectedCloseDate: z.iso.date({ error: "Use a date like 2027-01-31." }).nullable().optional(),
  /** Values for the workspace's custom fields, by key (task 2.8). */
  customFields: customFieldsInput.optional(),
});
export const dealCreate = dealFields;
export const dealUpdate = dealFields.partial().extend({ id: recordId, version, expected });

const caseFields = z.object({
  subject: requiredText("a subject"),
  description: text(10_000).default(""),
  contactId: optionalId,
  accountId: optionalId,
  /** Defaults to the first open status. */
  statusId: recordId.optional(),
  /** Defaults to "Normal" (or the first priority). */
  priorityId: recordId.optional(),
  /** Values for the workspace's custom fields, by key (task 2.8). */
  customFields: customFieldsInput.optional(),
});
export const caseCreate = caseFields.refine((c) => Boolean(c.contactId ?? c.accountId), {
  error: "Choose the contact or company this case is about.",
  path: ["contactId"],
});
export const caseUpdate = caseFields
  .partial()
  .extend({ id: recordId, version, expected, description: text(10_000).optional() });

export const archiveInput = z.object({ id: recordId, version });

/** Which record: its type and id, e.g. for a detail page. */
export const recordRef = z.object({ type: z.enum(LIST_TYPES), id: recordId });
export type RecordRefInput = z.infer<typeof recordRef>;

/** Create a record of any type; `data` is checked against that type's create schema. */
export const recordCreate = z.object({
  type: z.enum(LIST_TYPES),
  data: z.record(z.string(), z.unknown()),
});
/** Update a record of any type; `data` holds the changed fields plus `id` and `version`. */
export const recordUpdate = recordCreate;

/**
 * Convert a lead (task 2.9). By default the lead links to a contact with the same email or phone
 * and a company with the same name, creating whichever doesn't exist; a deal is optional.
 */
export const leadConvert = z.object({
  id: recordId,
  version,
  /** Link this contact instead of matching. */
  contactId: recordId.optional(),
  /** Create a new contact even if one matches. */
  newContact: z.boolean().optional(),
  /** Link this company instead of matching by name. */
  accountId: recordId.optional(),
  /** Also open a deal, linked to the contact and company. */
  deal: z
    .object({
      name: requiredText("a name for the deal"),
      amountMinor: z
        .number()
        .int()
        .min(0, { error: "Amounts can't be negative." })
        .nullable()
        .optional(),
    })
    .optional(),
});
export type LeadConvertInput = z.input<typeof leadConvert>;

export const leadConvertPreview = z.object({ id: recordId });
