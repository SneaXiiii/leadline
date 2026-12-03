"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  acceptInvitationInput,
  newPasswordField,
  type AcceptInvitationInput,
} from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { acceptInvitationAction } from "./actions.ts";

const withPassword = acceptInvitationInput.extend({ password: newPasswordField });

export function AcceptForm({
  invitationId,
  workspaceName,
  defaultName,
  askPassword,
}: {
  invitationId: string;
  workspaceName: string;
  defaultName: string;
  askPassword: boolean;
}) {
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const form = useForm<AcceptInvitationInput>({
    resolver: zodResolver(askPassword ? withPassword : acceptInvitationInput),
    defaultValues: {
      invitationId,
      fullName: defaultName,
      ...(askPassword ? { password: "" } : {}),
    },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(undefined);
    startTransition(async () => {
      const result = await acceptInvitationAction(values);
      if (!result.ok) setServerError(result.error);
    });
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="grid gap-4">
      {serverError ? <Alert tone="error">{serverError}</Alert> : null}
      <Field id="fullName" label="Your name" error={errors.fullName?.message}>
        <Input autoComplete="name" {...form.register("fullName")} />
      </Field>
      {askPassword ? (
        <Field
          id="password"
          label="Choose a password"
          hint="At least 8 characters. You'll use it to sign in next time."
          error={errors.password?.message}
        >
          <Input type="password" autoComplete="new-password" {...form.register("password")} />
        </Field>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Joining…" : `Join ${workspaceName}`}
      </Button>
    </form>
  );
}
