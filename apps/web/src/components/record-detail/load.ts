import "server-only";
import { getRecordDetail, NotFoundError, type RecordDetail } from "@leadline/core";
import { recordRef, type ListType } from "@leadline/core/schemas";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/lib/db.ts";
import { requireMember } from "@/lib/session.ts";

const load = cache(async (type: ListType, id: string): Promise<RecordDetail> => {
  const member = await requireMember();
  const ref = recordRef.safeParse({ type, id });
  if (!ref.success) notFound();
  try {
    return await getRecordDetail(getDb(), member, ref.data);
  } catch (error) {
    // Missing, archived or in another workspace: all look the same from outside.
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
});

/** A record and its related records for a detail page; a 404 if it isn't there for this person. */
export async function loadDetail<T extends ListType>(
  type: T,
  id: string,
): Promise<Extract<RecordDetail, { type: T }>> {
  const detail = await load(type, id);
  if (detail.type !== type) notFound();
  return detail as Extract<RecordDetail, { type: T }>;
}
