import { attachmentUrl, toErrorResponse } from "@leadline/core";
import { getDb } from "@/lib/db.ts";
import { memberFor } from "@/lib/api-member.ts";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { logger } from "@/lib/logger.ts";

/** Opens an attachment: a redirect to a link that works for five minutes. */
export async function GET(_request: Request, { params }: RouteContext<"/api/attachments/[id]">) {
  const member = await memberFor("records.read");
  if (member instanceof Response) return member;
  try {
    const url = await attachmentUrl(
      getDb(),
      member,
      { id: (await params).id },
      supabaseFileStore(),
    );
    return Response.redirect(url, 302);
  } catch (error) {
    const { status, body } = toErrorResponse(error, logger);
    return Response.json(body, { status });
  }
}
