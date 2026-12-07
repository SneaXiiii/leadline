import { z } from "zod";
import { emailField, newPasswordField } from "./auth.ts";

export const ROLES = ["admin", "manager", "member"] as const;
export const roleField = z.enum(ROLES, { error: "Choose a role." });
export type Role = z.infer<typeof roleField>;

export const inviteInput = z.object({ email: emailField, role: roleField });
export type InviteInput = z.infer<typeof inviteInput>;

export const changeRoleInput = z.object({ membershipId: z.uuid(), role: roleField });
export type ChangeRoleInput = z.infer<typeof changeRoleInput>;

/** Who a person reports to (task 5.2); null for nobody. */
export const setManagerInput = z.object({
  membershipId: z.uuid(),
  managerId: z.uuid().nullable(),
});

export const revokeInvitationInput = z.object({ invitationId: z.uuid() });

export const acceptInvitationInput = z.object({
  invitationId: z.uuid(),
  fullName: z
    .string()
    .trim()
    .min(1, { error: "Enter your name." })
    .max(100, { error: "Use at most 100 characters." }),
  /** Only for people arriving from an invitation email who have no password yet. */
  password: newPasswordField.optional(),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationInput>;
