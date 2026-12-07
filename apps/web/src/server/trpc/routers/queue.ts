import "server-only";
import { claimFor, nextLead, releaseClaim } from "@leadline/core";
import { claimRef } from "@leadline/core/schemas";
import { procedure, router } from "../init.ts";

/** The call queue (task 5.6): take the next lead, see who is calling one, let one go. */
export const queueRouter = router({
  next: procedure
    .meta({ permission: "leads.call" })
    .mutation(({ ctx }) => nextLead(ctx.db, ctx.member)),
  claim: procedure
    .meta({ permission: "records.read" })
    .input(claimRef)
    .query(({ ctx, input }) => claimFor(ctx.db, ctx.member, input)),
  release: procedure
    .meta({ permission: "leads.call" })
    .input(claimRef)
    .mutation(({ ctx, input }) => releaseClaim(ctx.db, ctx.member, input)),
});
