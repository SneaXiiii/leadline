import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { errorResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import { listLeads, queryFromSearchParams } from "@/modules/leads/list";

/** One page of the lead list: ?q=&status=&owner=&review=&sourceId=&sort=&dir=&offset=&limit= */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const page = await listLeads(getDb(), await getCurrentUser(), {
      ...queryFromSearchParams(params),
      offset: Number(params.get("offset") ?? 0),
      limit: Number(params.get("limit") ?? 100),
    });
    return Response.json(page);
  } catch (err) {
    return errorResponse(err);
  }
}
