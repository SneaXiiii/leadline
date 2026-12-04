// Placeholder for a script name that CLAUDE.md reserves but a later task builds.
const [name, task] = process.argv.slice(2);
process.stderr.write(
  `"pnpm ${name}" is not built yet. It arrives with task ${task} in docs/PLAN.md.\n`,
);
process.exit(1);
