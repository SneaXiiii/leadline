import { addAttachment, MAX_ATTACHMENT_BYTES, toErrorResponse } from "@leadline/core";
import { getDb } from "@/lib/db.ts";
import { crossSite, memberFor } from "@/lib/api-member.ts";
import { supabaseFileStore } from "@/lib/file-store.ts";
import { logger } from "@/lib/logger.ts";

/** Attach a file to a timeline entry (multipart form: interactionId, file). */
export async function POST(request: Request) {
  const refused = crossSite(request);
  if (refused) return refused;
  const member = await memberFor("activities.log");
  if (member instanceof Response) return member;

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ code: "VALIDATION", message: "Choose a file." }, { status: 422 });
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return Response.json(
      { code: "VALIDATION", message: "Files can be up to 25 MB." },
      { status: 413 },
    );
  }
  try {
    const attachment = await addAttachment(
      getDb(),
      member,
      { interactionId: form.get("interactionId"), fileName: file.name },
      new Uint8Array(await file.arrayBuffer()),
      supabaseFileStore(),
    );
    return Response.json(attachment, { status: 201 });
  } catch (error) {
    const { status, body } = toErrorResponse(error, logger);
    return Response.json(body, { status });
  }
}
