// Writes .env.local from the running local Supabase stack (`npx supabase start` first).
// Keeps any variables already in .env.local that this script doesn't manage.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const raw = execSync("npx supabase status -o json", {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
const status = JSON.parse(raw.slice(raw.indexOf("{")));

const managed = {
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY ?? status.ANON_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY,
  DATABASE_URL: status.DB_URL,
};
for (const [name, value] of Object.entries(managed)) {
  if (!value) throw new Error(`supabase status did not report a value for ${name}`);
}

const existing = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const kept = existing
  .split(/\r?\n/)
  .filter((line) => line.trim() && !Object.keys(managed).includes(line.split("=")[0].trim()));
if (!kept.some((line) => line.startsWith("PROVIDERS="))) kept.unshift("PROVIDERS=fake");

const lines = [...kept, ...Object.entries(managed).map(([k, v]) => `${k}=${v}`)];
writeFileSync(".env.local", lines.join("\n") + "\n");
console.log(`Wrote .env.local (${Object.keys(managed).join(", ")})`);
