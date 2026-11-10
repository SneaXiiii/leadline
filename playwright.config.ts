import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /reseed\.spec\.ts/ },
    // Specs that wipe the database run last, alone.
    {
      name: "destructive",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /reseed\.spec\.ts/,
      dependencies: ["chromium"],
    },
  ],
  // Uses the dev server and worker you already have running, or starts them. Needs the local
  // stack up and seeded (`npm run db:start`, `npm run db:reset`).
  webServer: [
    {
      command: "npm run dev",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "npm run worker",
      url: "http://localhost:3001/health",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
