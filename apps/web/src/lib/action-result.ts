import "server-only";
import { toErrorResponse, type ValidationIssue } from "@leadline/core";
import { logger } from "./logger.ts";

export type ActionResult = { ok: true } | { ok: false; error: string; issues?: ValidationIssue[] };

/** Turns an error from a service into a result a form can show. Unexpected errors are logged. */
export function actionError(error: unknown): ActionResult {
  const { body } = toErrorResponse(error, logger);
  return { ok: false, error: body.message, ...(body.issues ? { issues: body.issues } : {}) };
}
