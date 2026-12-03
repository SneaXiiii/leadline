import { v7 } from "uuid";

/** A new time-ordered UUIDv7. Every row id is generated in the app, not by the database. */
export function newId(): string {
  return v7();
}
