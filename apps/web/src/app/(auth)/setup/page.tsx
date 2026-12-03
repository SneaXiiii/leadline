import { isFirstRun } from "@leadline/core";
import { Card } from "@leadline/ui/card";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/lib/db.ts";
import { SetupForm } from "./setup-form.tsx";

export const metadata: Metadata = { title: "Set up · Leadline" };

/** First run only: creates the workspace and its first admin. Afterwards it sends you to sign-in. */
export default async function SetupPage() {
  // Reads the database: render per request, never at build time.
  await connection();
  if (!(await isFirstRun(getDb()))) redirect("/sign-in");
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-12">
      <div className="grid gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Set up Leadline</h1>
        <p className="text-muted-foreground">
          Create your company&apos;s workspace. You&apos;ll be its first admin and can invite your
          team next.
        </p>
      </div>
      <Card>
        <SetupForm />
      </Card>
    </main>
  );
}
