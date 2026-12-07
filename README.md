# Leadline

A CRM for the whole customer life. Leadline keeps leads and customers in one place and records
every contact with them, from the first cold call to support years later.

> **Status: Phase 1.** Leadline runs on your own laptop for a small team (four people) and for
> demos. There is no hosting yet, and no email, WhatsApp or calling integrations. Those come
> later; see [Where it's going](#where-its-going) and [`docs/PLAN.md`](docs/PLAN.md).

## What works today

- **Records:** contacts, companies, leads, deals (in pipelines you set up) and support cases, with
  custom fields. Fast lists of thousands of rows with search, filters, sorting, column choice and
  saved views.
- **One timeline per record:** calls, emails, WhatsApp messages, meetings and notes logged by hand,
  with attachments and uploaded call transcripts. Search covers names, notes and transcripts.
- **Tasks and callbacks:** due today, overdue and upcoming, each in the contact's own time.
- **Import and export:** Excel, CSV and shared Google Sheets come in through a column-mapping
  wizard. It spots duplicates, shows a review before saving, and can be undone. Any list exports
  to Excel or CSV.
- **Team mode:** admins, managers and members each see what they should. Assignment, a "Next lead"
  call queue that never gives two people the same lead, live updates, "who's viewing", and a
  warning when two people edit the same record. There is field history with undo, and an audit log.
- **Reports:** leads by status, deals by stage, open cases by status, and each person's activity
  this week.

## Set it up (about 30 minutes)

Most of the time goes on downloads: Docker Desktop, the Supabase images (about 2 GB) and the
packages. You need about 10 GB of free disk space and 8 GB of RAM.

### 1. Install the tools (15–20 minutes, once)

| Tool                                                              | Check it works    |
| ----------------------------------------------------------------- | ----------------- |
| [Node.js 26 LTS](https://nodejs.org/)                             | `node -v` → v26.x |
| pnpm, via Corepack (comes with Node): `corepack enable pnpm`      | `pnpm -v` → 12.x  |
| [Git](https://git-scm.com/downloads)                              | `git --version`   |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | `docker info`     |

On Windows, `winget install OpenJS.NodeJS.LTS Git.Git Docker.DockerDesktop` installs the first
three; restart the terminal afterwards. Leadline also runs natively on Windows. WSL2 is optional.

The Supabase CLI (the local database) is installed with the project's packages. You don't need to
install it separately.

### 2. Get Leadline running (10 minutes)

Start Docker Desktop and wait until it says it's running. Then:

```bash
git clone https://github.com/SneaXiiii/leadline.git
cd leadline
pnpm install         # packages (2–3 minutes)
cp .env.example .env.local   # your settings file (PowerShell: copy .env.example .env.local)
pnpm db:start        # the local database, sign-in, files and live updates (first time: 5 minutes)
pnpm env:local       # fills .env.local with this machine's database settings
pnpm db:reset        # creates the tables and loads sample data (1 minute)
pnpm dev             # the app, at http://localhost:3000
```

Open http://localhost:3000 and click one of the names under **Dev login**. You're in.

### 3. Check everything is green (optional, 10 minutes)

```bash
pnpm check                                       # lint, types, unit and integration tests
pnpm --filter @leadline/web exec playwright install chromium   # once
pnpm test:e2e                                    # end-to-end tests in a real browser
```

### If something goes wrong

- **`pnpm db:start` fails with a Docker error:** Docker Desktop isn't running yet. Start it, wait,
  and try again.
- **A port is already in use (3000, 54321–54324):** something else is using it. Stop the other
  app, or run `pnpm db:stop` if an old Leadline database is still running.
- **The app says a variable is missing:** run `pnpm env:local` again (with the database started).
  Every variable is listed and explained in [`.env.example`](.env.example).
- **Sign-in works but the lists are empty:** run `pnpm db:reset` to reload the sample data.

## Sign-ins

Every seeded person's password is `leadline-demo`, or use one-click **Dev login** on the sign-in
page.

- **Development data** (`pnpm db:reset`): workspace _Northwind Leads_, 5,000 contacts.
  `admin@northwind.test`, `manager@northwind.test`, `sara@northwind.test`, `omar@northwind.test`.
- **Demo data** (`pnpm demo`): workspace _Crescent Packaging_, a made-up packaging supplier with
  three months of history.
  `ayesha@crescent.test` (admin), `bilal@crescent.test` (manager), `sara@crescent.test` and
  `hamza@crescent.test` (members).

What each role can see is in the [demo runbook](docs/runbooks/demo.md#demo-sign-ins).

## Show it to people

```bash
pnpm demo
```

This resets the database to the demo company, builds the app the way it would ship, and serves it
to your whole network. It prints an address like `http://192.168.1.7:3000`: anyone on the same
Wi-Fi can open it on a laptop, tablet or phone. A yellow **Demo data** banner shows on every
screen. It won't wipe real data: if the database holds anything besides sample data, it stops and
asks.

For people somewhere else, a free Cloudflare quick tunnel gives the demo a temporary public link.
The [demo runbook](docs/runbooks/demo.md) has the steps, what to do if devices can't connect,
and a 10-minute demo script.

## Commands

| Command                | What it does                                                          |
| ---------------------- | --------------------------------------------------------------------- |
| `pnpm dev`             | The app at http://localhost:3000, reloading as you edit               |
| `pnpm db:start`        | Start the local database (Docker); `pnpm db:stop` stops it            |
| `pnpm db:reset`        | Wipe the local database, create the tables, load development data     |
| `pnpm db:reset --demo` | The same with demo data instead                                       |
| `pnpm check`           | Lint, formatting, types, dependency rules, unit and integration tests |
| `pnpm test:e2e`        | End-to-end tests (Playwright, with accessibility checks)              |
| `pnpm demo`            | Production build with demo data, on your local network                |
| `pnpm simulate`        | Many simulated people working at once, checked for lost edits         |

## How it's built

TypeScript throughout: Next.js 16 and React 19 with Tailwind and shadcn/ui; tRPC and TanStack
Query; Postgres via the Supabase CLI's local stack (sign-in, files, live updates) with Drizzle
ORM; row-level security on every table; pg-boss for background jobs; Vitest and Playwright for
tests. The full list and the rules are in [`CLAUDE.md`](CLAUDE.md).

```text
apps/web/          the Next.js app: pages, API, tRPC router
packages/core/     business logic, permissions, timeline, import and export
packages/db/       database schema, migrations, row-level security, seed data
packages/ui/       shared components
packages/testing/  test helpers and sample files
docs/              PLAN.md (the build plan), progress-log.md, runbooks/
```

## Where it's going

After Phase 1, once there are paying clients: hosting, Google sign-in and backups, then optional
**modules**, one at a time: email (Gmail, Outlook), WhatsApp, calling with recording,
transcription and AI summaries. The core never depends on a module. Each module can be switched
off, and the core keeps working if a module fails. Everything a module automates can also be done
by hand.

## Privacy

Leadline holds personal data. Phone numbers are stored in one standard format, logs never contain
personal data, and every change is in the audit log. The demo and the tests use only made-up
data. Never put real customer data on a machine that runs `pnpm demo` or a tunnel.
