import { Writable } from "node:stream";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  toErrorResponse,
  ValidationError,
} from "./errors.ts";
import { createLogger } from "./logger.ts";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { log: createLogger({}, stream), lines };
}

describe("toErrorResponse", () => {
  test.each([
    [new NotFoundError(), 404, "NOT_FOUND"],
    [new ForbiddenError(), 403, "FORBIDDEN"],
    [new ConflictError(), 409, "CONFLICT"],
    [new ValidationError(), 422, "VALIDATION"],
  ])("%s maps to %i", (error, status, code) => {
    const { log, lines } = capture();
    const response = toErrorResponse(error, log);
    expect(response.status).toBe(status);
    expect(response.body).toMatchObject({ code, message: error.message });
    expect(lines).toEqual([]); // expected errors aren't logged as failures
  });

  test("a validation error carries its field issues", () => {
    const { log } = capture();
    const error = new ValidationError("Check the form.", [{ path: "email", message: "invalid" }]);
    expect(toErrorResponse(error, log).body.issues).toEqual([
      { path: "email", message: "invalid" },
    ]);
  });

  test("a Zod error at a boundary becomes a validation error", () => {
    const { log } = capture();
    const parsed = z.object({ email: z.email() }).safeParse({ email: "nope" });
    if (parsed.success) throw new Error("expected invalid input");
    const response = toErrorResponse(parsed.error, log);
    expect(response.status).toBe(422);
    expect(response.body.issues?.[0]?.path).toBe("email");
  });

  test("a conflict says who changed what", () => {
    const { log } = capture();
    const error = new ConflictError(undefined, { field: "stage", changedBy: "user-2" });
    expect(toErrorResponse(error, log).body.details).toEqual({
      field: "stage",
      changedBy: "user-2",
    });
  });

  test("an unexpected error is logged and answered with a generic 500", () => {
    const { log, lines } = capture();
    const response = toErrorResponse(new Error("connection refused at 10.0.0.5"), log);
    expect(response).toEqual({
      status: 500,
      body: { code: "INTERNAL", message: "Something went wrong. Please try again." },
    });
    expect(lines.join("")).toContain("connection refused");
  });
});
