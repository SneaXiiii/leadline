import { getDb } from "@/db";
import { errorResponse } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth/session";
import { getImport } from "@/modules/import/service";

/** How an import is going. The import page asks every second while it runs. */
export async function GET(_request: Request, context: RouteContext<"/api/imports/[id]">) {
  try {
    const { id } = await context.params;
    const row = await getImport(getDb(), await getCurrentUser(), id);
    return Response.json({
      status: row.status,
      totalRows: row.totalRows,
      processedRows: row.processedRows,
      importedRows: row.importedRows,
      error: row.error,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
