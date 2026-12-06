import { MAX_IMPORT_BYTES, toErrorResponse, uploadImport } from "@leadline/core";
import { crossSite, memberFor } from "@/lib/api-member.ts";
import { getDb } from "@/lib/db.ts";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { logger } from "@/lib/logger.ts";

/** Start an import from an uploaded sheet (multipart form: file, a .csv or .xlsx). */
export async function POST(request: Request) {
  const refused = crossSite(request);
  if (refused) return refused;
  const member = await memberFor("imports.manage");
  if (member instanceof Response) return member;

  // Refuse an oversized upload before reading it.
  if (Number(request.headers.get("content-length") ?? "0") > MAX_IMPORT_BYTES + 64 * 1024) {
    return Response.json(
      { code: "VALIDATION", message: "Sheets can be up to 20 MB." },
      { status: 413 },
    );
  }
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ code: "VALIDATION", message: "Choose a file." }, { status: 422 });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return Response.json(
      { code: "VALIDATION", message: "Sheets can be up to 20 MB." },
      { status: 413 },
    );
  }
  try {
    const summary = await uploadImport(
      getDb(),
      member,
      { fileName: file.name },
      new Uint8Array(await file.arrayBuffer()),
      supabaseFileStore("imports"),
    );
    return Response.json(summary, { status: 201 });
  } catch (error) {
    const { status, body } = toErrorResponse(error, logger);
    return Response.json(body, { status });
  }
}
