import { exportList, toErrorResponse } from "@leadline/core";
import { crossSite, memberFor } from "@/lib/api-member.ts";
import { getDb } from "@/lib/db.ts";
import { logger } from "@/lib/logger.ts";

/** Export a list view as a file (task 4.9). Body: the list query plus `format` and `columns`. */
export async function POST(request: Request) {
  const refused = crossSite(request);
  if (refused) return refused;
  const member = await memberFor("records.export");
  if (member instanceof Response) return member;
  try {
    const input: unknown = await request.json();
    const file = await exportList(getDb(), member, input);
    return new Response(file.bytes, {
      headers: {
        "content-type": file.contentType,
        "content-disposition": `attachment; filename="${file.fileName}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    const { status, body } = toErrorResponse(error, logger);
    return Response.json(body, { status });
  }
}
