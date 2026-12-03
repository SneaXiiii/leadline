"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { setupInput, type SetupInput } from "@leadline/core/schemas";
import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { setUp } from "./actions.ts";

export function SetupForm() {
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const form = useForm<SetupInput>({
    resolver: zodResolver(setupInput),
    defaultValues: { workspaceName: "", fullName: "", email: "", password: "" },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(undefined);
    startTransition(async () => {
      const result = await setUp(values);
      if (!result.ok) setServerError(result.error);
    });
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="grid gap-4">
      {serverError ? <Alert tone="error">{serverError}</Alert> : null}
      <Field id="workspaceName" label="Company name" error={errors.workspaceName?.message}>
        <Input autoComplete="organization" {...form.register("workspaceName")} />
      </Field>
      <Field id="fullName" label="Your name" error={errors.fullName?.message}>
        <Input autoComplete="name" {...form.register("fullName")} />
      </Field>
      <Field id="email" label="Your email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" {...form.register("email")} />
      </Field>
      <Field
        id="password"
        label="Choose a password"
        hint="At least 8 characters."
        error={errors.password?.message}
      >
        <Input type="password" autoComplete="new-password" {...form.register("password")} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Setting up…" : "Create workspace"}
      </Button>
    </form>
  );
}
