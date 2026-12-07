import "server-only";
import {
  assignRecords,
  convertLead,
  createRecord,
  listFilterOptions,
  listRecords,
  previewLeadConversion,
  updateRecord,
} from "@leadline/core";
import {
  assignQuery,
  leadConvert,
  leadConvertPreview,
  listOptionsInput,
  listQuery,
  recordCreate,
  recordUpdate,
} from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

export const recordsRouter = router({
  /** One page of a list view (infinite query: pass back `nextCursor` as `cursor`). */
  list: procedure
    .meta({ permission: "records.read" })
    .input(listQuery)
    .query(({ ctx, input }) => listRecords(ctx.db, ctx.member, input)),
  /** Gives every record a list view shows to one person (task 5.1). */
  assign: procedure
    .meta({ permission: "records.assign" })
    .input(assignQuery)
    .mutation(({ ctx, input }) => assignRecords(ctx.db, ctx.member, input)),
  listOptions: procedure
    .meta({ permission: "records.read" })
    .input(listOptionsInput)
    .query(({ ctx, input }) => listFilterOptions(ctx.db, ctx.member, input)),
  /** Creates a contact, company, lead, deal or case; returns its id and name. */
  create: procedure
    .meta({ permission: "records.create" })
    .input(recordCreate)
    .mutation(({ ctx, input }) => createRecord(ctx.db, ctx.member, input)),
  /** Updates the fields sent (plus `id` and an optional `version` check). */
  update: procedure
    .meta({ permission: "records.update" })
    .input(recordUpdate)
    .mutation(({ ctx, input }) => updateRecord(ctx.db, ctx.member, input)),
  /** What converting a lead would link to: a matching contact and company. */
  convertPreview: procedure
    .meta({ permission: "records.read" })
    .input(leadConvertPreview)
    .query(({ ctx, input }) => previewLeadConversion(ctx.db, ctx.member, input)),
  /** Converts a lead into a contact, company and optional deal. */
  convertLead: procedure
    .meta({ permission: "records.update" })
    .input(leadConvert)
    .mutation(({ ctx, input }) => convertLead(ctx.db, ctx.member, input)),
});
