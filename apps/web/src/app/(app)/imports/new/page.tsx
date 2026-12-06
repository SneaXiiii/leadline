import { can } from "@leadline/core";
import type { Metadata } from "next";
import { CannotImport } from "@/components/imports/cannot-import.tsx";
import { StartImport } from "@/components/imports/start-import.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Import · Leadline" };

export default async function NewImportPage() {
  const member = await requireMember();
  if (!can(member.role, "imports.manage")) return <CannotImport />;
  return (
    <main className="flex flex-col gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
        <p className="text-muted-foreground">
          Bring in leads or contacts from a spreadsheet. Next you choose which column goes where;
          nothing is saved until you confirm.
        </p>
      </div>
      <StartImport />
    </main>
  );
}
