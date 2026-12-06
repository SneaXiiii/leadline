import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkEnv, serverEnvSchema } from "@leadline/core";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_SERVER } from "next/constants";

// The repo keeps one .env.local at the root; Next.js only reads env files in apps/web.
// Variables already set in the environment win.
const rootEnv = fileURLToPath(new URL("../../.env.local", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // pg-boss (background jobs) loads the pg driver at run time; keep it out of the bundle.
  serverExternalPackages: ["pg-boss"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default function config(phase: string): NextConfig {
  // Refuse to start (dev or production server) with a broken environment. A build skips this,
  // so a fresh clone builds before .env.local exists.
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_SERVER) {
    const result = checkEnv(serverEnvSchema, process.env);
    if (!result.ok) {
      process.stderr.write(`\n${result.message}\n\n`);
      process.exit(1);
    }
  }
  return nextConfig;
}
