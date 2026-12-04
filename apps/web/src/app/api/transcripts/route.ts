import { addTranscript, MAX_TRANSCRIPT_BYTES, toErrorResponse } from "@leadline/core";
import { crossSite, memberFor } from "@/lib/api-member.ts";
import { getDb } from "@/lib/db.ts";
import { logger } from "@/lib/logger.ts";

/** Add a call's transcript (multipart form: interactionId, file: .txt, .docx, .vtt or .srt). */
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
  if (file.size > MAX_TRANSCRIPT_BYTES) {
    return Response.json(
      { code: "VALIDATION", message: "Transcript files can be up to 10 MB." },
      { status: 413 },
    );
  }
  try {
    const transcript = await addTranscript(
      getDb(),
      member,
      { interactionId: form.get("interactionId"), fileName: file.name },
      new Uint8Array(await file.arrayBuffer()),
    );
    return Response.json(
      { id: transcript.id, sourceFileName: transcript.sourceFileName },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toErrorResponse(error, logger);
    return Response.json(body, { status });
  }
}
