import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// Tests create accounts through Supabase and the database, using the root .env.local.
const rootEnv = fileURLToPath(new URL("../../.env.local", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const port = 3000;
const baseURL = `http://localhost:${port}`;
const ci = Boolean(process.env.CI);
// Specs read this to know what they're testing: CI runs the production build.
process.env.E2E_SERVER_MODE = ci ? "production" : "development";

const FIRST_RUN = /first-run[\\/].*\.spec\.ts$/;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: FIRST_RUN },
    // CLAUDE.md: every screen works at 360 px wide.
    {
      name: "narrow",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 } },
      testIgnore: FIRST_RUN,
    },
    // Specs that need an empty database run alone, after everything else.
    {
      name: "first-run",
      use: { ...devices["Desktop Chrome"] },
      testMatch: FIRST_RUN,
      dependencies: ["desktop", "narrow"],
    },
  ],
  // Locally this reuses a running `pnpm dev`; CI tests the production build.
  webServer: {
    command: ci ? "pnpm build && pnpm start" : "pnpm dev",
    url: baseURL,
    reuseExistingServer: !ci,
    timeout: 180_000,
  },
});
