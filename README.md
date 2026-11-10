# Leadline

A shared workspace for sales teams that turns a spreadsheet of leads into an organized, trackable pipeline — and keeps that spreadsheet up to date as the team works.

> **Status:** Stage 0 (foundations) in progress — 11 of 13 tasks done. The last two (CI and staging) need accounts set up; see [docs/progress-log.md](docs/progress-log.md). See [docs/tasks.md](docs/tasks.md) for the live task list.

## Docs

| Doc                                          | What it's for                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [docs/tasks.md](docs/tasks.md)               | **Start here.** The ordered task list, with status, dependencies and the test that proves each one |
| [docs/progress-log.md](docs/progress-log.md) | What happened last, what is half-done, and what is waiting on a person. Read this to resume        |
| [docs/build-plan.md](docs/build-plan.md)     | Why it's built this way: architecture, data model, conflict handling, stages                       |
| [docs/original/](docs/original/)             | The original Word versions of both docs. The Markdown copies above are the ones kept up to date    |

## Picking up work

1. Read the [build plan](docs/build-plan.md) once, end to end.
2. Get the app running locally (see [Getting started](#getting-started)).
3. In [docs/tasks.md](docs/tasks.md), take the first task that is `To do` and whose **Needs** are all `Done`. Mark it `In progress (your name)`.
4. Branch as `feat/<id>-<short-name>` (e.g. `feat/1.4-phone-cleanup`) and put the task ID in commit messages.
5. A task is done when the test in its **Test** column is in the repo and passing — not when the code is written.
6. Before opening a pull request, run `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm test`. Then mark the task `Done` and update the Progress table in the same pull request.

## What it does

Most small sales teams live in a spreadsheet: one tab of names, phone numbers and emails, a "status" column everyone overwrites, and notes scattered across cells. It works until two people call the same lead, a note gets lost, or someone sorts the sheet halfway through the day.

Leadline keeps the spreadsheet your team already uses, and adds the structure it's missing:

- **Bring your leads in.** Connect a Google Sheet or an Excel workbook on OneDrive/SharePoint, or upload an Excel or CSV file. Map your columns once; extra columns are kept, not dropped.
- **See them clearly.** A fast, searchable lead list with filters and saved views, and a page for each lead showing every detail and its full history.
- **Work them.** Call or email in one click, log the outcome, change the status, add notes and schedule callbacks.
- **Stay in sync.** Status, last contact, next follow-up and notes are written back to the original sheet automatically.
- **Work as a team.** Many reps at once, without calling the same lead, overwriting each other's edits or double-booking a callback.

## How it works

Leadline keeps its own database as the single source of truth and syncs with your spreadsheet in the background. The sheet stays your input and your record, but it is never the live database — spreadsheets have no row locking or stable row IDs, so letting ten people write to one directly would lose changes.

| Source                             | Connection | Updates written back             |
| ---------------------------------- | ---------- | -------------------------------- |
| Google Sheets                      | Live link  | Automatically                    |
| Excel on OneDrive / SharePoint     | Live link  | Automatically                    |
| Excel or CSV file on your computer | Upload     | Download an updated copy anytime |

On first sync Leadline adds a hidden `crm_id` column to the sheet, so it always finds the right row — even after someone sorts, filters or inserts rows.

## Working together without conflicts

- **Edits save per field.** Two people editing different fields of the same lead both succeed.
- **Clashes are caught, not lost.** If two people change the same field, the second person sees who changed it and decides what to keep.
- **History is append-only.** Calls, emails and notes are always added, never overwritten.
- **One lead, one caller.** The call queue hands each lead to one rep at a time, and open leads show who is working them.
- **No double-booked callbacks.** A rep can't hold two callbacks in the same slot, enforced by the database itself.
- **Live screens.** Changes appear instantly for everyone.

## Tech stack

| Layer                   | Choice                                                        |
| ----------------------- | ------------------------------------------------------------- |
| Language                | TypeScript                                                    |
| Web app + API           | Next.js 16 (React 19)                                         |
| UI                      | Tailwind CSS, shadcn/ui, TanStack Table                       |
| Database                | PostgreSQL (Supabase) with Drizzle ORM                        |
| Auth                    | Supabase Auth — Google and Microsoft sign-in                  |
| Realtime                | Supabase Realtime                                             |
| Background jobs         | pg-boss worker                                                |
| Spreadsheets            | Google Sheets API, Microsoft Graph, ExcelJS, Papa Parse       |
| Phone numbers           | libphonenumber-js                                             |
| Calling & email (later) | Twilio Voice, Gmail API / Microsoft Graph                     |
| Hosting                 | Vercel (web), Railway or Fly.io (worker), Supabase (database) |
| Quality                 | Vitest, Playwright, Sentry, GitHub Actions                    |

## Project layout

```
docs/                 build plan, task list, original Word files
src/app/              Next.js routes and pages
src/db/               Drizzle schema, database client, seed data
src/jobs/             background jobs and the queue (run by scripts/worker.mts)
src/lib/              shared code: auth and roles, environment, feature flags, dev clock
src/test/             test helpers: rollback database fixture, row builders, fixture generator
e2e/                  Playwright browser tests
fixtures/             sample spreadsheets with known problems, for import tests
drizzle/              SQL migrations, generated from the schema
src/modules/          one folder per feature module
  workspaces/         create a workspace, invites, team page         (stage 0)
  import/             uploads, parsers, column mapping, dedupe       (stage 1)
  leads/              lead list and page, activities, callbacks      (stages 1–3)
  sync/               two-way sheet sync                             (stage 4)
  comms/              email, calling, reminders                      (stage 5)
  reports/            dashboards, data export                        (stage 6)
src/providers/        interfaces for outside services, with fakes for local work and tests
```

Code outside `src/providers/` never calls Google, Microsoft, email or phone services directly. It goes through `createProviders()`, which returns fakes unless `PROVIDERS=real`.

## Getting started

**Prerequisites**

- Node.js 24 (see `.nvmrc`).
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), running. The local database, auth and realtime run in Docker containers. On Windows, Docker needs WSL 2 (`wsl --install`, then restart).
- The Supabase CLI doesn't need a separate install: it's a dev dependency, so `npm install` brings it and you run it as `npx supabase`.

What works today:

```bash
git clone <repo-url>
cd leadline
npm install
npx playwright install chromium   # once, for the browser tests
npm run db:start             # start local Postgres, auth and realtime in Docker (first run downloads images)
npm run env:local            # write .env.local from the running stack (PROVIDERS=fake by default)
npm run db:reset             # wipe the local database, apply all migrations, load seed data
npm run dev                  # web app on http://localhost:3000
npm run worker               # in a second terminal: background jobs
```

Open http://localhost:3000 and use **Dev login** to sign in as a seeded user: `admin@leadline.test`, `manager@leadline.test`, `rep1@leadline.test` to `rep5@leadline.test`, or `newcomer@leadline.test` (not in a workspace yet). The **Dev tools** link on the home page resets the data, moves the clock, runs test jobs and switches feature flags. http://localhost:3000/api/health should say `"ok": true`.

Everyday commands:

```bash
npm test                     # unit tests
npm run test:int             # integration tests, on their own leadline_test database
npm run test:e2e             # Playwright browser tests (starts the app and worker if they aren't running)
npm run lint                 # ESLint
npm run typecheck            # TypeScript (generates Next.js route types first)
npm run format               # Prettier; CI uses format:check
npm run db:generate          # after editing src/db/schema.ts: write the SQL migration into drizzle/
npm run seed -- --leads 500  # reseed with other sizes (also --reps, --seed)
npm run fixtures             # rewrite the sample spreadsheets in fixtures/
npm run db:status            # URLs and keys of the local stack (Studio at http://127.0.0.1:54323)
npm run db:stop              # stop the containers
```

Coming later (task number in brackets):

```bash
npm run simulate             # many reps at once                    (3.9)
```

## Roadmap

| Stage | Focus                                                               | Milestone                   |
| ----- | ------------------------------------------------------------------- | --------------------------- |
| 0     | Foundations — auth, workspaces, roles, schema                       |                             |
| 1     | Import & view — uploads, Google Sheets, column mapping, lead list   |                             |
| 2     | Actions & notes — call/email logging, statuses, notes, callbacks    | MVP: one rep can work leads |
| 3     | Team mode — assignment, call queue, live updates, conflict handling |                             |
| 4     | Write-back sync — two-way Google Sheets and Excel sync              | Team beta                   |
| 5     | Communication — send email from Gmail/Outlook, browser calling      |                             |
| 6     | Reporting & launch — dashboards, security review, onboarding        | Launch                      |

## Privacy

Leads are personal data. Leadline supports do-not-call and unsubscribe flags, role-based access to lead details, a full audit log, regular backups, and export or deletion of a lead's data on request.
