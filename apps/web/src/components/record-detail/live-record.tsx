import type { ListType } from "@leadline/core/schemas";
import { requireMember } from "@/lib/session.ts";
import { LiveRecordClient } from "./live-record-client.tsx";

/** Live updates and "who's viewing" for a detail page (task 5.5), as the signed-in person. */
export async function LiveRecord({ type, id }: { type: ListType; id: string }) {
  const member = await requireMember();
  return (
    <LiveRecordClient
      type={type}
      id={id}
      me={{ userId: member.userId, name: member.fullName || member.email }}
    />
  );
}
