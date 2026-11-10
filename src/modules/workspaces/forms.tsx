"use client";

import { useActionState } from "react";
import {
  acceptInviteAction,
  createWorkspaceAction,
  inviteMemberAction,
  removeMemberAction,
  revokeInviteAction,
  type FormState,
} from "./actions";

const inputClass =
  "rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const primaryButton =
  "rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 " +
  "disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";
const quietButton =
  "rounded-md border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-50 disabled:opacity-60 " +
  "dark:border-zinc-700 dark:hover:bg-zinc-800";

function Feedback({ state }: { state: FormState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-400">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="text-sm text-green-700 dark:text-green-400">
        {state.message}
      </p>
    );
  }
  return null;
}

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspaceAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Workspace name
        <input
          name="name"
          required
          maxLength={80}
          placeholder="Acme Sales"
          className={inputClass}
        />
      </label>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={primaryButton}>
        Create workspace
      </button>
    </form>
  );
}

export function AcceptInviteForm({
  inviteId,
  workspaceName,
}: {
  inviteId: string;
  workspaceName: string;
}) {
  const [state, action, pending] = useActionState(acceptInviteAction, {});
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="inviteId" value={inviteId} />
      <button type="submit" disabled={pending} className={primaryButton}>
        Join {workspaceName}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteMemberAction, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm font-medium">
          Email
          <input
            name="email"
            type="email"
            required
            placeholder="teammate@company.com"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Role
          <select name="role" defaultValue="rep" className={inputClass}>
            <option value="rep">Rep</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button type="submit" disabled={pending} className={primaryButton}>
          Send invite
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function RevokeInviteButton({ inviteId, email }: { inviteId: string; email: string }) {
  const [state, action, pending] = useActionState(revokeInviteAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="inviteId" value={inviteId} />
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending}
        className={quietButton}
        aria-label={`Withdraw invite for ${email}`}
      >
        Withdraw
      </button>
    </form>
  );
}

export function RemoveMemberButton({ userId, name }: { userId: string; name: string }) {
  const [state, action, pending] = useActionState(removeMemberAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="userId" value={userId} />
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending}
        className={quietButton}
        aria-label={`Remove ${name}`}
      >
        Remove
      </button>
    </form>
  );
}
