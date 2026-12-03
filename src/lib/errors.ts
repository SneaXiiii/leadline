/** The signed-in user isn't allowed to do this. API routes answer 403. */
export class ForbiddenError extends Error {
  constructor(message = "You don't have access to this.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** Something the user can fix, such as a blank name. The message is safe to show them. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

/** The message to show a user for an error thrown by feature code. */
export function userMessage(err: unknown): string {
  // By name as well as by class: a development hot reload can leave two copies of a class.
  if (
    err instanceof ForbiddenError ||
    err instanceof UserError ||
    (err instanceof Error && (err.name === "ForbiddenError" || err.name === "UserError"))
  ) {
    return err.message;
  }
  console.error(err);
  return "Something went wrong. Please try again.";
}
