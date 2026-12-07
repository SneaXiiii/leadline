import { ZodError } from "zod";
import type { Logger } from "./logger.ts";

export type AppErrorCode = "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" | "VALIDATION";

/** An error a user can act on. Its message is safe to show them. Map it with `toErrorResponse`. */
export abstract class AppError extends Error {
  abstract readonly code: AppErrorCode;
}

/** The record doesn't exist, or the caller isn't allowed to know it exists. */
export class NotFoundError extends AppError {
  readonly code = "NOT_FOUND";
  constructor(message = "That record wasn't found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** The caller's role doesn't allow this action. */
export class ForbiddenError extends AppError {
  readonly code = "FORBIDDEN";
  constructor(message = "You don't have permission to do that.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Someone else changed the record first, or the action clashes with existing data. */
export class ConflictError extends AppError {
  readonly code = "CONFLICT";
  readonly details: Record<string, unknown> | undefined;
  constructor(
    message = "Someone else changed this first. Reload to see their changes.",
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ConflictError";
    this.details = details;
  }
}

export interface ValidationIssue {
  path: string;
  message: string;
}

/** The input is invalid. `issues` say which fields and why. */
export class ValidationError extends AppError {
  readonly code = "VALIDATION";
  readonly issues: ValidationIssue[];
  constructor(message = "Some fields need fixing.", issues: ValidationIssue[] = []) {
    super(message);
    this.name = "ValidationError";
    this.issues = issues;
  }

  static fromZod(error: ZodError): ValidationError {
    return new ValidationError(
      "Some fields need fixing.",
      error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
}

const STATUS: Record<AppErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  VALIDATION: 422,
};

export interface ErrorResponse {
  status: number;
  body: {
    code: AppErrorCode | "INTERNAL";
    message: string;
    issues?: ValidationIssue[];
    details?: Record<string, unknown>;
  };
}

/**
 * The one place errors become responses. App errors keep their message and code; anything else
 * is logged in full and answered with a generic 500, so internals never reach the user.
 */
export function toErrorResponse(error: unknown, log: Logger): ErrorResponse {
  const appError = error instanceof ZodError ? ValidationError.fromZod(error) : error;
  if (appError instanceof AppError) {
    return {
      status: STATUS[appError.code],
      body: {
        code: appError.code,
        message: appError.message,
        ...(appError instanceof ValidationError ? { issues: appError.issues } : {}),
        ...(appError instanceof ConflictError && appError.details
          ? { details: appError.details }
          : {}),
      },
    };
  }
  log.error({ err: error }, "unexpected error");
  return {
    status: 500,
    body: { code: "INTERNAL", message: "Something went wrong. Please try again." },
  };
}
