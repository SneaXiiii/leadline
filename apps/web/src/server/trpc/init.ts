import "server-only";
import { AppError, findMember, toErrorResponse, type AppErrorCode } from "@leadline/core";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import { logger } from "@/lib/logger.ts";
import type { Context } from "./context.ts";

const t = initTRPC.context<Context>().create({ transformer: superjson });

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

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;

export const publicProcedure = t.procedure.use(mapErrors);

/** Signed in and a member of a workspace: `ctx.member` holds who and with which role. */
export const memberProcedure = publicProcedure.use(async ({ ctx, next }) => {
  if (!ctx.userId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in first." });
  const member = await findMember(ctx.db, ctx.userId);
  if (!member) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You're not in a workspace yet." });
  }
  return next({ ctx: { ...ctx, member } });
});
