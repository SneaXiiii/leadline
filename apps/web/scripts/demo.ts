// `pnpm demo` (task 6.2): resets the local database to the demo company, builds the app and
// serves it to the local network on port 3000 with one-click sign-in, then prints the address
// to open on other devices. See docs/runbooks/demo.md.
//
//   pnpm demo                  reset to the demo data, build, serve
//   pnpm demo -- --keep-data   serve what's in the database now (e.g. after a break)
//   pnpm demo -- --skip-build  reuse the last build
//   pnpm demo -- --wipe        reset even though the database holds other data
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connect } from "@leadline/db";
import { DEMO_USERS, DEMO_WORKSPACE, SEED_PASSWORD } from "@leadline/db/seed";
import { lanAddresses } from "../src/demo/lan.ts";
import { otherData } from "../src/demo/other-data.ts";

const PORT = 3000;
const root = fileURLToPath(new URL("../../../", import.meta.url));
const web = fileURLToPath(new URL("../", import.meta.url));

const { values: flags } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    "keep-data": { type: "boolean", default: false },
    "skip-build": { type: "boolean", default: false },
    wipe: { type: "boolean", default: false },
  },
});

const out = (line = "") => process.stdout.write(`${line}\n`);
function stop(message: string): never {
  process.stderr.write(`\n${message}\n\n`);
  process.exit(1);
}

/** Runs a command in the repo, showing its output; stops the demo if it fails. */
function run(command: string, cwd = root): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, stdio: "inherit", shell: true });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else stop(`"${command}" failed (exit code ${String(code)}).`);
    });
  });
}

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      resolve(false);
    });
  });
}

// 1. Nothing else on the port, and the database is up.
if (await portInUse(PORT)) {
  stop(`Port ${String(PORT)} is in use. Stop whatever is running there (\`pnpm dev\`?) first.`);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) stop("DATABASE_URL isn't set. Run `pnpm db:start`, then `pnpm env:local`.");
const { hostname } = new URL(databaseUrl);
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname)) {
  stop("pnpm demo only runs against the local database (DATABASE_URL points elsewhere).");
}

// 2. The demo data, unless the database holds something a reset would lose.
if (!flags["keep-data"]) {
  const { db, close } = connect(databaseUrl, { max: 1 });
  const found = await otherData(db)
    .catch(() => stop("Can't reach the local database. Start Docker, then run `pnpm db:start`."))
    .finally(() => close());
  if ((found.workspaces.length || found.people.length) && !flags.wipe) {
    stop(
      [
        "pnpm demo resets the local database to the demo company, and this database holds",
        "data that isn't seeded or test data:",
        ...found.workspaces.map((name) => `  workspace "${name}"`),
        ...found.people.slice(0, 10).map((email) => `  ${email}`),
        "",
        "To delete it and load the demo, run `pnpm demo -- --wipe`.",
        "To demo with what's there instead, run `pnpm demo -- --keep-data`.",
      ].join("\n"),
    );
  }
  out("Loading the demo data (pnpm db:reset --demo)...");
  await run("pnpm db:reset --demo");
}

// 3. A production build. The browser reaches Supabase through the app (next.config.ts), so
//    other devices need nothing but port 3000.
if (!flags["skip-build"]) {
  out("\nBuilding the app...");
  await run("pnpm build", web);
}

// 4. Serve it to the network, with one-click sign-in.
const server = spawn(`pnpm exec next start --hostname 0.0.0.0 --port ${String(PORT)}`, {
  cwd: web,
  stdio: ["inherit", "ignore", "inherit"],
  shell: true,
  env: { ...process.env, DEMO_LOGIN: "true", LEADLINE_DEMO: "true" },
});
server.on("exit", (code) => process.exit(code ?? 0));

for (let tries = 0; ; tries++) {
  const ready = await fetch(`http://127.0.0.1:${String(PORT)}/sign-in`, { redirect: "manual" })
    .then((r) => r.status < 500)
    .catch(() => false);
  if (ready) break;
  if (tries > 120) stop("The app didn't start within a minute.");
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const [lan, ...others] = lanAddresses(networkInterfaces());
const url = (host: string) => `http://${host}:${String(PORT)}`;
out("");
out(`Leadline demo is running: "${DEMO_WORKSPACE.name}" (fictional data).`);
out(`  On this computer:    ${url("localhost")}`);
if (lan) {
  out(`  On the same Wi-Fi:   ${url(lan.address)}   <- open this on the other devices`);
  for (const other of others) out(`  (also ${url(other.address)}, ${other.adapter})`);
} else {
  out("  This computer isn't on a network, so only it can open the demo.");
}
out("");
out(`Sign in with one click as anyone, or with password "${SEED_PASSWORD}":`);
for (const user of DEMO_USERS)
  out(`  ${user.role.padEnd(8)} ${user.fullName.padEnd(15)} ${user.email}`);
out("");
out("Viewers off this network: docs/runbooks/demo.md (Cloudflare quick tunnel).");
out("If other devices can't connect, allow Node.js through the Windows firewall (runbook).");
out("Press Ctrl+C to stop.");
