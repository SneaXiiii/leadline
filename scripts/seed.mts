// Fills the local database with seed data: `npm run seed -- --leads 5000 --reps 5`.
// Replaces whatever data is there. Run by `npm run db:reset` with the defaults.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { connect } from "../src/db";
import { dataDigest, seed } from "../src/db/seed";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const { values } = parseArgs({
  options: { leads: { type: "string" }, reps: { type: "string" }, seed: { type: "string" } },
});
const number = (name: "leads" | "reps" | "seed") => {
  if (values[name] === undefined) return undefined;
  const parsed = Number(values[name]);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`--${name} must be a whole number`);
  return parsed;
};

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set. Run `npm run env:local` first.");
if (
  !/@(127\.0\.0\.1|localhost)[:/]/.test(databaseUrl) &&
  process.env.SEED_ALLOW_REMOTE !== "true"
) {
  throw new Error(
    "Refusing to seed a database that isn't on this machine, because seeding deletes all data. " +
      "Set SEED_ALLOW_REMOTE=true to seed staging on purpose.",
  );
}

const { db, close } = connect(databaseUrl, { max: 1 });
try {
  const { result, digest } = await db.transaction(async (tx) => {
    const result = await seed(tx, {
      leads: number("leads"),
      reps: number("reps"),
      seed: number("seed"),
    });
    return { result, digest: await dataDigest(tx) };
  });
  console.log(
    `Seeded ${result.leads} leads, ${result.users} users, ${result.activities} activities, ` +
      `${result.notes} notes, ${result.tasks} callbacks.`,
  );
  console.log(`Data fingerprint: ${digest}`);
} finally {
  await close();
}
