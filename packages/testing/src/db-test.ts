import { connect, type Transaction } from "@leadline/db";
import { afterAll, test as base } from "vitest";
import { testDatabaseUrl } from "./database.ts";

const { db: testDb, close } = connect(testDatabaseUrl(), { max: 1 });
afterAll(close);

class Rollback extends Error {}

/**
 * `test` with a `db` fixture: an open transaction on the test database that is rolled back when
 * the test ends, so tests never see each other's rows.
 *
 *   test("...", async ({ db }) => { await db.insert(...) });
 */
export const test = base.extend<{ db: Transaction }>({
  // Vitest reads a fixture's dependencies from this destructuring, so it must be a pattern.
  // eslint-disable-next-line no-empty-pattern
  db: async ({}, use) => {
    await testDb
      .transaction(async (tx) => {
        await use(tx);
        throw new Rollback();
      })
      .catch((err: unknown) => {
        if (!(err instanceof Rollback)) throw err;
      });
  },
});

/**
 * Runs a write the database should refuse and returns the name of the constraint that refused it
 * (or the error message when none is named). Fails the test if the write succeeds. The write runs
 * in a savepoint, so the test's transaction stays usable afterwards.
 */
export async function rejectedBy(
  db: Transaction,
  write: (tx: Transaction) => Promise<unknown>,
): Promise<string> {
  try {
    await db.transaction(write);
  } catch (err) {
    const cause = err instanceof Error && err.cause !== undefined ? err.cause : err;
    const { constraint_name, message } = cause as { constraint_name?: string; message?: string };
    return constraint_name ?? message ?? String(cause);
  }
  throw new Error("Expected the database to reject this write, but it succeeded");
}
