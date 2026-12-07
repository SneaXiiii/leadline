import "server-only";
import {
  AppError,
  can,
  ConflictError,
  findMember,
  toErrorResponse,
  type Action,
  type AppErrorCode,
} from "@leadline/core";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import { logger } from "@/lib/logger.ts";
import type { Context } from "./context.ts";

/** Every procedure declares the action it performs; the permission service decides who may. */
export interface Meta {
  permission: Action;
}

const t = initTRPC
  .context<Context>()
  .meta<Meta>()
  .create({
    transformer: superjson,
    // A clash (task 5.3) carries who changed which field, for the "keep mine or take theirs" prompt.
    errorFormatter: ({ shape, error }) => ({
      ...shape,
      data: {
        ...shape.data,
        conflict:
          error.cause instanceof ConflictError && error.cause.details ? error.cause.details : null,
      },
    }),
  });

const TRPC_CODES: Record<AppErrorCode, TRPCError["code"]> = {
  NOT_FOUND: "NOT_FOUND",
  FORBIDDEN: "FORBIDDEN",
  CONFLICT: "CONFLICT",
  VALIDATION: "UNPROCESSABLE_CONTENT",
};

/** Service errors become tRPC errors with the same meaning; anything unexpected is logged. */
function toTRPCError(error: TRPCError): TRPCError {
  const cause = error.cause ?? error;
  if (cause instanceof AppError || cause instanceof ZodError) {
    const { body } = toErrorResponse(cause, logger);
    if (body.code !== "INTERNAL") {
      return new TRPCError({ code: TRPC_CODES[body.code], message: body.message, cause });
    }
  }
  if (error.code === "INTERNAL_SERVER_ERROR") {
    const { body } = toErrorResponse(cause, logger);
    return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: body.message, cause });
  }
  return error;
}

const mapErrors = t.middleware(async ({ next }) => {
  const result = await next();
  if (!result.ok) throw toTRPCError(result.error);
  return result;
});

/**
 * Runs before input parsing on every procedure: the caller must be signed in, in a workspace,
 * and hold a role that allows the procedure's declared permission. A procedure that declares
 * no permission is refused outright (fail closed).
 */
const authorize = t.middleware(async ({ ctx, meta, path, next }) => {
  if (!meta?.permission) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: `Procedure "${path}" declares no permission.`,
    });
  }
  if (!ctx.userId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in first." });
  const member = await findMember(ctx.db, ctx.userId);
  if (!member) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You're not in a workspace yet." });
  }
  if (!can(member.role, meta.permission)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You don't have permission to do that." });
  }
  return next({ ctx: { ...ctx, member } });
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;

/** The only procedure builder. Declare `.meta({ permission })` on every procedure. */
export const procedure = t.procedure.use(mapErrors).use(authorize);
