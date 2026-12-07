// `pnpm --filter @leadline/db seed` (also the last step of `pnpm db:reset`). With `--demo`
// (`pnpm db:reset --demo`) it loads the demo company instead (task 6.1).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEMO_USERS,
  DEMO_WORKSPACE,
  SEED_PASSWORD,
  SEED_USERS,
  SEED_WORKSPACE,
  seed,
  seedDemo,
} from "./index.ts";

const rootEnv = fileURLToPath(new URL("../../../../.env.local", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run \`pnpm env:local\` first.`);
  return value;
}

const demo = process.argv.includes("--demo");
const options = {
  databaseUrl: required("DATABASE_URL"),
  supabaseUrl: required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecretKey: required("SUPABASE_SECRET_KEY"),
};
if (demo) await seedDemo(options);
else await seed(options);

const [workspace, users] = demo ? [DEMO_WORKSPACE, DEMO_USERS] : [SEED_WORKSPACE, SEED_USERS];
process.stdout.write(
  [
    `Seeded "${workspace.name}". Sign in with password "${SEED_PASSWORD}" as:`,
    ...users.map((u) => `  ${u.role.padEnd(8)} ${u.email}`),
    "",
  ].join("\n"),
);
