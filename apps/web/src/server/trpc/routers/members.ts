import "server-only";
import {
  changeRole,
  setManager,
  inviteMember,
  listInvitations,
  listTeam,
  revokeInvitation,
} from "@leadline/core";
import {
  changeRoleInput,
  inviteInput,
  revokeInvitationInput,
  setManagerInput,
} from "@leadline/core/schemas";
import { supabaseAuthAdmin } from "@/lib/auth-admin.ts";
import { procedure, router } from "../init.ts";

export const membersRouter = router({
  list: procedure
    .meta({ permission: "members.read" })
    .query(({ ctx }) => listTeam(ctx.db, ctx.member)),
  invitations: procedure
    .meta({ permission: "invitations.read" })
    .query(({ ctx }) => listInvitations(ctx.db, ctx.member)),
  invite: procedure
    .meta({ permission: "members.invite" })
    .input(inviteInput)
    .mutation(({ ctx, input }) =>
      inviteMember(ctx.db, supabaseAuthAdmin(), ctx.member, input, {
        redirectTo: `${ctx.origin}/welcome`,
      }),
    ),
  changeRole: procedure
    .meta({ permission: "members.change_role" })
    .input(changeRoleInput)
    .mutation(({ ctx, input }) => changeRole(ctx.db, ctx.member, input)),
  /** Who a person reports to (task 5.2). */
  setManager: procedure
    .meta({ permission: "members.change_role" })
    .input(setManagerInput)
    .mutation(({ ctx, input }) => setManager(ctx.db, ctx.member, input)),
  revokeInvitation: procedure
    .meta({ permission: "invitations.revoke" })
    .input(revokeInvitationInput)
    .mutation(({ ctx, input }) => revokeInvitation(ctx.db, ctx.member, input)),
});
