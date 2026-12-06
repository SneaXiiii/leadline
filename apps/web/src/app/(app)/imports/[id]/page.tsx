import { can } from "@leadline/core";
import type { Metadata } from "next";
import { CannotImport } from "@/components/imports/cannot-import.tsx";
import { MapColumns } from "@/components/imports/map-columns.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Map columns · Leadline" };

export default async function ImportPage({ params }: PageProps<"/imports/[id]">) {
  const member = await requireMember();
  if (!can(member.role, "imports.manage")) return <CannotImport />;
  const { id } = await params;
  return <MapColumns id={id} />;
}
