import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests read DATABASE_URL for the local stack (`pnpm db:start`, `pnpm env:local`).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const sources = "{apps,packages}/**/src/**";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: [`${sources}/*.test.{ts,tsx}`],
          exclude: ["**/node_modules/**", "**/*.int.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: [`${sources}/*.int.test.ts`],
          exclude: ["**/node_modules/**"],
          globalSetup: ["packages/testing/src/global-setup.ts"],
          // One database: files run one after another, each test in its own rolled-back transaction.
          fileParallelism: false,
        },
      },
    ],
  },
});
