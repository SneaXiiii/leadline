// `pnpm --filter @leadline/db seed` (also the last step of `pnpm db:reset`).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SEED_PASSWORD, SEED_USERS, SEED_WORKSPACE, seed } from "./index.ts";

const rootEnv = fileURLToPath(new URL("../../../../.env.local", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run \`pnpm env:local\` first.`);
  return value;
}

await seed({
  databaseUrl: required("DATABASE_URL"),
  supabaseUrl: required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecretKey: required("SUPABASE_SECRET_KEY"),
});

process.stdout.write(
  [
    `Seeded "${SEED_WORKSPACE.name}". Sign in with password "${SEED_PASSWORD}" as:`,
    ...SEED_USERS.map((u) => `  ${u.role.padEnd(8)} ${u.email}`),
    "",
  ].join("\n"),
);
