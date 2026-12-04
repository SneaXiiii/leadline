import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

// Runs the repo's real dependency-cruiser rules against a throwaway repo with one bad import of
// each kind, so a rule that silently stops matching fails this test.
const config = fileURLToPath(new URL("../../../.dependency-cruiser.cjs", import.meta.url));
const depcruise = fileURLToPath(
  new URL("../node_modules/dependency-cruiser/bin/dependency-cruiser.mjs", import.meta.url),
);

const files: Record<string, string> = {
  "tsconfig.depcruise.json": "{}",
  "packages/db/src/index.ts": "export const db = 1;\n",
  "packages/ui/src/button.ts": "export const Button = 1;\n",
  "packages/core/src/good.ts": 'export { db } from "../../db/src/index.ts";\n',
  "packages/core/src/imports-next.ts": 'import "next/server";\n',
  "packages/core/src/imports-ui.ts": 'import "../../ui/src/button.ts";\n',
  "packages/db/src/imports-core.ts": 'import "../../core/src/good.ts";\n',
  "apps/web/src/imports-postgres.ts": 'import "postgres";\n',
  "packages/modules/email/src/index.ts": 'import "../../whatsapp/src/index.ts";\n',
  "packages/modules/whatsapp/src/index.ts": 'import "../../../core/src/good.ts";\n',
  "packages/modules/whatsapp/src/imports-ui.ts": 'import "../../../ui/src/button.ts";\n',
};

let root = "";
let violations: string[] = [];

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "leadline-boundaries-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const run = spawnSync(
    process.execPath,
    [depcruise, "apps", "packages", "--config", config, "--output-type", "json"],
    { cwd: root, encoding: "utf8" },
  );
  const result = JSON.parse(run.stdout) as {
    summary: { violations: { from: string; to: string; rule: { name: string } }[] };
  };
  violations = result.summary.violations
    .filter((v) => v.rule.name !== "not-to-unresolvable")
    .map((v) => `${v.rule.name}: ${v.from}`)
    .sort();
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("package boundaries", () => {
  test("each forbidden import is reported by its rule, and nothing else is", () => {
    expect(violations).toEqual(
      [
        "core-imports-only-db: packages/core/src/imports-ui.ts",
        "core-no-framework: packages/core/src/imports-next.ts",
        "db-is-the-floor: packages/db/src/imports-core.ts",
        "modules-import-only-core-and-db: packages/modules/whatsapp/src/imports-ui.ts",
        "modules-independent: packages/modules/email/src/index.ts",
        "only-db-talks-to-postgres: apps/web/src/imports-postgres.ts",
      ].sort(),
    );
  });

  test("core importing db is allowed", () => {
    expect(violations.some((v) => v.endsWith("packages/core/src/good.ts"))).toBe(false);
  });
});
