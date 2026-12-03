import { isFirstRun } from "@leadline/core";
import { Card } from "@leadline/ui/card";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db.ts";
import { devLoginEnabled } from "@/lib/dev-login.ts";
import { getUserId } from "@/lib/session.ts";
import { DevLogin } from "./dev-login.tsx";
import { SignInForm } from "./sign-in-form.tsx";

export const metadata: Metadata = { title: "Sign in · Leadline" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  if (await isFirstRun(getDb())) redirect("/setup");
  if (await getUserId()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in to Leadline</h1>
      <Card>
        <SignInForm next={typeof next === "string" ? next : undefined} />
      </Card>
      {devLoginEnabled() ? <DevLogin /> : null}
    </main>
  );
}
