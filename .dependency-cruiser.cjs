// Package boundaries from CLAUDE.md, checked by `pnpm deps` (part of `pnpm check`).
const FRAMEWORK = "(^|/)node_modules/(next|react|react-dom)/|^(next|react|react-dom)(/|$)";
const POSTGRES_DRIVER =
  "(^|/)node_modules/(postgres|pg|pg-boss)/|^(postgres|pg|pg-boss)(/|$)|drizzle-orm/(postgres-js|node-postgres)";
const TEST_FILE = "[.](int[.])?(test|spec)[.]tsx?$";

/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "core-no-framework",
      comment: "packages/core never imports Next.js or React.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: FRAMEWORK },
    },
    {
      name: "core-imports-only-db",
      comment: "packages/core imports only packages/db (never apps, ui, testing or a module).",
      severity: "error",
      from: { path: "^packages/core/", pathNot: TEST_FILE },
      to: { path: "^(apps|packages/(ui|testing|modules|config))/" },
    },
    {
      name: "db-is-the-floor",
      comment: "packages/db depends on no other workspace package.",
      severity: "error",
      from: { path: "^packages/db/", pathNot: TEST_FILE },
      to: { path: "^(apps|packages/(core|ui|testing|modules|config))/" },
    },
    {
      name: "only-db-talks-to-postgres",
      comment: "Only packages/db may use a Postgres driver.",
      severity: "error",
      from: { pathNot: "^packages/db/" },
      to: { path: POSTGRES_DRIVER },
    },
    {
      name: "modules-independent",
      comment: "A module never imports another module.",
      severity: "error",
      from: { path: "^packages/modules/([^/]+)/" },
      to: { path: "^packages/modules/", pathNot: "^packages/modules/$1/" },
    },
    {
      name: "modules-import-only-core-and-db",
      comment: "A module may import core and db, not apps, ui or testing.",
      severity: "error",
      from: { path: "^packages/modules/", pathNot: TEST_FILE },
      to: { path: "^(apps|packages/(ui|testing|config))/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-unresolvable",
      comment: "Every import must resolve.",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: "(^|/)(node_modules|[.]next|[.]turbo|dist|coverage|test-results|playwright-report|migrations)/|next-env[.]d[.]ts$",
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.depcruise.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
      extensions: [".ts", ".tsx", ".d.ts", ".js", ".mjs", ".cjs", ".json"],
    },
  },
};
