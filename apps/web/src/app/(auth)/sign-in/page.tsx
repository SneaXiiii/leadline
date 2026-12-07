import { isFirstRun } from "@leadline/core";
import { Alert } from "@leadline/ui/alert";
import { Card } from "@leadline/ui/card";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { DemoBanner } from "@/components/demo-banner.tsx";
import { getDb } from "@/lib/db.ts";
import { devLoginEnabled } from "@/lib/dev-login.ts";
import { getUserId } from "@/lib/session.ts";
import { DevLogin } from "./dev-login.tsx";
import { SignInForm } from "./sign-in-form.tsx";

export const metadata: Metadata = { title: "Sign in · Leadline" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  // Reads the database: render per request, never at build time.
  await connection();
  if (await isFirstRun(getDb())) redirect("/setup");
  if (await getUserId()) redirect("/");
  const { next, error } = await searchParams;
  return (
    <>
      <DemoBanner />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to Leadline</h1>
        {error === "link" ? (
          <Alert tone="error">
            That link has expired or was already used. Sign in, or ask for a new one.
          </Alert>
        ) : null}
        <Card>
          <SignInForm next={typeof next === "string" ? next : undefined} />
        </Card>
        {devLoginEnabled() ? <DevLogin /> : null}
      </main>
    </>
  );
}
