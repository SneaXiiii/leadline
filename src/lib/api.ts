import { ForbiddenError, UserError } from "@/lib/errors";

/** Turns an error thrown by feature code into the JSON answer an API route gives. */
export function errorResponse(err: unknown): Response {
  if (err instanceof ForbiddenError) return Response.json({ error: err.message }, { status: 403 });
  if (err instanceof UserError) return Response.json({ error: err.message }, { status: 400 });
  console.error(err);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
