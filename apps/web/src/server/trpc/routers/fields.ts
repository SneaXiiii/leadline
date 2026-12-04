import "server-only";
import {
  archiveFieldDefinition,
  createFieldDefinition,
  listFieldDefinitions,
  updateFieldDefinition,
} from "@leadline/core";
import {
  fieldDefinitionArchive,
  fieldDefinitionCreate,
  fieldDefinitionList,
  fieldDefinitionUpdate,
} from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** Custom fields: everyone reads them (forms and lists need them); admins define them. */
export const fieldsRouter = router({
  list: procedure
    .meta({ permission: "records.read" })
    .input(fieldDefinitionList)
    .query(({ ctx, input }) => listFieldDefinitions(ctx.db, ctx.member, input)),
  create: procedure
    .meta({ permission: "fields.manage" })
    .input(fieldDefinitionCreate)
    .mutation(({ ctx, input }) => createFieldDefinition(ctx.db, ctx.member, input)),
  update: procedure
    .meta({ permission: "fields.manage" })
    .input(fieldDefinitionUpdate)
    .mutation(({ ctx, input }) => updateFieldDefinition(ctx.db, ctx.member, input)),
  archive: procedure
    .meta({ permission: "fields.manage" })
    .input(fieldDefinitionArchive)
    .mutation(({ ctx, input }) => archiveFieldDefinition(ctx.db, ctx.member, input)),
});
