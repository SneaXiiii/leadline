// `pnpm simulate -- --users 10 --minutes 5` (task 5.8): N people working one list at the same
// time for M minutes, then checks for lost edits and double claims. Exits 1 if either is found.
// It writes to the database and deletes what it wrote, so it only runs against a local one.
import { parseArgs } from "node:util";
import { z } from "zod";
import { simulate } from "../src/simulate/run.ts";

const args = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    users: { type: "string", default: "10" },
    minutes: { type: "string", default: "5" },
    contacts: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const options = z
  .object({
    users: z.coerce.number().int().min(1).max(100),
    minutes: z.coerce.number().positive().max(120),
    contacts: z.coerce.number().int().min(1).max(10_000).optional(),
    keep: z.boolean(),
    databaseUrl: z
      .url({ error: "DATABASE_URL must be set (run `pnpm env:local`)." })
      .refine((url) => LOCAL_HOSTS.has(new URL(url).hostname), {
        error: "The simulator only runs against a local database.",
      }),
  })
  .parse({ ...args.values, databaseUrl: process.env.DATABASE_URL });

const out = (line: string) => process.stdout.write(`${line}\n`);

const result = await simulate({
  databaseUrl: options.databaseUrl,
  users: options.users,
  durationMs: options.minutes * 60_000,
  ...(options.contacts ? { contacts: options.contacts } : {}),
  keep: options.keep,
  report: out,
});

out("");
out(`Ran ${result.seconds.toFixed(0)} s with ${String(result.users)} people.`);
for (const [action, n] of Object.entries(result.actions).sort()) {
  out(`  ${action.padEnd(14)} ${String(n)}`);
}
out(
  `Clashes: ${String(result.clashes.total)} ` +
    `(kept mine ${String(result.clashes.keptMine)}, took theirs ${String(result.clashes.tookTheirs)})`,
);
out(`Lost edits: ${String(result.lostEdits.length)}`);
for (const line of result.lostEdits.slice(0, 20)) out(`  ${line}`);
out(`Double claims: ${String(result.doubleClaims.length)}`);
for (const line of result.doubleClaims.slice(0, 20)) out(`  ${line}`);
if (result.errors.length) {
  out(`Unexpected errors: ${String(result.errors.length)}`);
  for (const line of [...new Set(result.errors)].slice(0, 20)) out(`  ${line}`);
}
out(result.ok ? "PASS" : "FAIL");
process.exitCode = result.ok ? 0 : 1;
