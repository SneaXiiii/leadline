import { can } from "@leadline/core";
import type { Metadata } from "next";
import { CannotImport } from "@/components/imports/cannot-import.tsx";
import { ReviewImport } from "@/components/imports/review-import.tsx";
import { requireMember } from "@/lib/session.ts";

export const metadata: Metadata = { title: "Review import · Leadline" };

export default async function ReviewImportPage({ params }: PageProps<"/imports/[id]/review">) {
  const member = await requireMember();
  if (!can(member.role, "imports.manage")) return <CannotImport />;
  const { id } = await params;
  return <ReviewImport id={id} />;
}
