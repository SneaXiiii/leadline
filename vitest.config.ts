import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests read DATABASE_URL for the local stack (`pnpm db:start`, `pnpm env:local`).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const sources = "{apps,packages}/**/src/**";

export default defineConfig({
  resolve: {
    alias: [
      // The web app's path alias (apps/web/tsconfig.json).
      { find: /^@\//, replacement: fileURLToPath(new URL("./apps/web/src/", import.meta.url)) },
      // Tests run on the server side; "server-only" is a no-op there, as in Next.js.
      {
        find: /^server-only$/,
        replacement: fileURLToPath(
          new URL("./apps/web/node_modules/server-only/empty.js", import.meta.url),
        ),
      },
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: [`${sources}/*.test.{ts,tsx}`],
          exclude: ["**/node_modules/**", "**/*.int.test.ts", "**/*.speed.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: [`${sources}/*.int.test.ts`],
          exclude: ["**/node_modules/**"],
          globalSetup: ["packages/testing/src/global-setup.ts"],
          // One database: files run one after another, each test in its own rolled-back transaction.
          fileParallelism: false,
        },
      },
      {
        extends: true,
        test: {
          // Timing checks against the local database (`pnpm test:speed`). Kept out of `pnpm check`:
          // they are slow, and the rows they roll back slow down the tests that follow.
          name: "speed",
          include: [`${sources}/*.speed.test.ts`],
          exclude: ["**/node_modules/**"],
          globalSetup: ["packages/testing/src/global-setup.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
