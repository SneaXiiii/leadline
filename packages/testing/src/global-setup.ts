import { runMigrations } from "@leadline/db/migrate";
import { testDatabaseUrl } from "./database.ts";

/** Runs once before the integration tests: applies any migrations not yet applied. */
export default async function setup(): Promise<void> {
  await runMigrations(testDatabaseUrl());
}
