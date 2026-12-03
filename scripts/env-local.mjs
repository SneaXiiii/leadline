// Writes .env.local from the running local Supabase stack (`pnpm db:start` first).
// Keeps any variables already in .env.local that this script doesn't manage.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const raw = execSync("pnpm exec supabase status -o json", {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
/** @type {Record<string, string | undefined>} */
const status = JSON.parse(raw.slice(raw.indexOf("{")));

/** @type {Record<string, string | undefined>} */
const managed = {
  DATABASE_URL: status.DB_URL,
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
};
for (const [name, value] of Object.entries(managed)) {
  if (!value) throw new Error(`supabase status did not report a value for ${name}`);
}

const managedNames = Object.keys(managed);
const existing = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const kept = existing
  .split(/\r?\n/)
  .filter((line) => line.trim() && !managedNames.includes(line.split("=")[0]?.trim() ?? ""));

const lines = [...kept, ...Object.entries(managed).map(([k, v]) => `${k}=${v ?? ""}`)];
writeFileSync(".env.local", lines.join("\n") + "\n");
console.log(`Wrote .env.local (${managedNames.join(", ")})`);
