import { recreateDatabase } from "@leadline/db";
import { serverDatabaseUrl, TEST_DATABASE_NAME } from "./database.ts";

/** Runs once before the integration tests: rebuilds the test database from the migrations. */
export default async function setup(): Promise<void> {
  await recreateDatabase(serverDatabaseUrl(), TEST_DATABASE_NAME);
}
