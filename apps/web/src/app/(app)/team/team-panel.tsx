"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { inviteInput, ROLES, type InviteInput, type Role } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { NativeSelect } from "@leadline/ui/native-select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTRPC } from "@/trpc/client.tsx";

const ROLE_LABELS: Record<Role, string> = { admin: "Admin", manager: "Manager", member: "Member" };

export function TeamPanel({ isAdmin, currentUserId }: { isAdmin: boolean; currentUserId: string }) {
  return (
    <div className="grid gap-8">
      {isAdmin ? <InviteForm /> : null}
      <Members isAdmin={isAdmin} currentUserId={currentUserId} />
      {isAdmin ? <PendingInvitations /> : null}
    </div>
  );
}

function InviteForm() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string }>();
  const form = useForm<InviteInput>({
    resolver: zodResolver(inviteInput),
    defaultValues: { email: "", role: "member" },
  });
  const invite = useMutation(
    trpc.members.invite.mutationOptions({
      onSuccess: async (result, input) => {
        setStatus({
          tone: "success",
          text: result.emailed
            ? `Invitation sent to ${input.email}.`
            : `${input.email} already has an account. They'll see the invitation when they sign in.`,
        });
        form.reset();
        await queryClient.invalidateQueries({ queryKey: trpc.members.invitations.queryKey() });
      },
      onError: (error) => {
        setStatus({ tone: "error", text: error.message });
      },
    }),
  );
  const { errors } = form.formState;

  return (
    <section aria-labelledby="invite-heading" className="grid gap-4">
      <h2 id="invite-heading" className="text-lg font-semibold">
        Invite a teammate
      </h2>
      {status ? <Alert tone={status.tone}>{status.text}</Alert> : null}
      <form
        noValidate
        className="grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end"
        onSubmit={(e) => {
          setStatus(undefined);
          void form.handleSubmit((values) => {
            invite.mutate(values);
          })(e);
        }}
      >
        <Field id="invite-email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...form.register("email")} />
        </Field>
        <Field id="invite-role" label="Role" error={errors.role?.message}>
          <NativeSelect {...form.register("role")}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" disabled={invite.isPending}>
          {invite.isPending ? "Sending…" : "Send invitation"}
        </Button>
      </form>
    </section>
  );
}

function Members({ isAdmin, currentUserId }: { isAdmin: boolean; currentUserId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const team = useQuery(trpc.members.list.queryOptions());
  const [error, setError] = useState<string>();
  const changeRole = useMutation(
    trpc.members.changeRole.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.members.list.queryKey() }),
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const setManager = useMutation(
    trpc.members.setManager.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.members.list.queryKey() }),
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const managers = team.data?.filter((p) => p.role === "manager") ?? [];

  return (
    <section aria-labelledby="members-heading" className="grid gap-4">
      <h2 id="members-heading" className="text-lg font-semibold">
        Members
      </h2>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {team.isPending ? <p className="text-muted-foreground">Loading the team…</p> : null}
      {team.error ? <Alert tone="error">{team.error.message}</Alert> : null}
      {team.data ? (
        <ul className="divide-y rounded-xl border">
          {team.data.map((person) => {
            const name = person.fullName || person.email;
            return (
              <li
                key={person.membershipId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {name}
                    {person.userId === currentUserId ? (
                      <span className="text-muted-foreground"> (you)</span>
                    ) : null}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{person.email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && person.role === "member" ? (
                    // A member's manager sees their records (task 5.2).
                    <NativeSelect
                      aria-label={`Manager for ${name}`}
                      className="w-44"
                      value={person.managerId ?? ""}
                      disabled={setManager.isPending}
                      onChange={(e) => {
                        setError(undefined);
                        setManager.mutate({
                          membershipId: person.membershipId,
                          managerId: e.target.value || null,
                        });
                      }}
                    >
                      <option value="">No manager</option>
                      {managers.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.fullName || m.email}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : null}
                  {isAdmin ? (
                    <NativeSelect
                      aria-label={`Role for ${name}`}
                      className="w-36"
                      value={person.role}
                      disabled={changeRole.isPending}
                      onChange={(e) => {
                        setError(undefined);
                        changeRole.mutate({
                          membershipId: person.membershipId,
                          role: e.target.value as Role,
                        });
                      }}
                    >
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <span className="text-sm">{ROLE_LABELS[person.role]}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

function PendingInvitations() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const pending = useQuery(trpc.members.invitations.queryOptions());
  const revoke = useMutation(
    trpc.members.revokeInvitation.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: trpc.members.invitations.queryKey() }),
    }),
  );

  return (
    <section aria-labelledby="pending-heading" className="grid gap-4">
      <h2 id="pending-heading" className="text-lg font-semibold">
        Pending invitations
      </h2>
      {revoke.error ? <Alert tone="error">{revoke.error.message}</Alert> : null}
      {pending.data?.length === 0 ? (
        <p className="text-muted-foreground">No open invitations.</p>
      ) : null}
      {pending.data && pending.data.length > 0 ? (
        <ul className="divide-y rounded-xl border">
          {pending.data.map((invitation) => (
            <li
              key={invitation.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{invitation.email}</p>
                <p className="text-sm text-muted-foreground">
                  {ROLE_LABELS[invitation.role]} · expires{" "}
                  {invitation.expiresAt.toLocaleDateString()}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={revoke.isPending}
                onClick={() => {
                  revoke.mutate({ invitationId: invitation.id });
                }}
              >
                Withdraw<span className="sr-only"> invitation for {invitation.email}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
