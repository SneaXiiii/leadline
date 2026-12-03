import "server-only";
import {
  changeRole,
  inviteMember,
  listInvitations,
  listTeam,
  revokeInvitation,
} from "@leadline/core";
import { changeRoleInput, inviteInput, revokeInvitationInput } from "@leadline/core/schemas";
import { supabaseAuthAdmin } from "@/lib/auth-admin.ts";
import { memberProcedure, router } from "../init.ts";

export const membersRouter = router({
  list: memberProcedure.query(({ ctx }) => listTeam(ctx.db, ctx.member)),
  invitations: memberProcedure.query(({ ctx }) => listInvitations(ctx.db, ctx.member)),
  invite: memberProcedure.input(inviteInput).mutation(({ ctx, input }) =>
    inviteMember(ctx.db, supabaseAuthAdmin(), ctx.member, input, {
      redirectTo: `${ctx.origin}/welcome`,
    }),
  ),
  changeRole: memberProcedure
    .input(changeRoleInput)
    .mutation(({ ctx, input }) => changeRole(ctx.db, ctx.member, input)),
  revokeInvitation: memberProcedure
    .input(revokeInvitationInput)
    .mutation(({ ctx, input }) => revokeInvitation(ctx.db, ctx.member, input)),
});
