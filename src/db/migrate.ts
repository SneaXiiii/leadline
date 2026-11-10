import { migrate } from "drizzle-orm/postgres-js/migrator";
import { connect } from "./index";

/** Folder of SQL migrations written by `npm run db:generate`, relative to the repo root. */
export const MIGRATIONS_FOLDER = "drizzle";

/** Applies every migration that hasn't run yet on the given database. */
export async function runMigrations(databaseUrl: string): Promise<void> {
  const { db, close } = connect(databaseUrl, { max: 1 });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await close();
  }
}
