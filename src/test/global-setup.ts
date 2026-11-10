import postgres from "postgres";
import { runMigrations } from "@/db/migrate";
import { adminDatabaseUrl, TEST_DATABASE_NAME, testDatabaseUrl } from "./database-url";

/** Runs once before the integration tests: rebuilds the test database from the migrations. */
export default async function setup() {
  const admin = postgres(adminDatabaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await admin`drop database if exists ${admin(TEST_DATABASE_NAME)} with (force)`;
    await admin`create database ${admin(TEST_DATABASE_NAME)}`;
  } finally {
    await admin.end();
  }
  await runMigrations(testDatabaseUrl());
}
