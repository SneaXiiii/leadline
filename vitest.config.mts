import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // *.int.test.ts need the local database; they run with `npm run test:int`.
    exclude: ["src/**/*.int.test.ts"],
  },
});
