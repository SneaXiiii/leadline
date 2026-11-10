# Leadline — Development Tasks

Nov 10, 2026 · Taha

> This is the maintained task list and the place to track progress. The original Word file is in [original/](original/). Stages, stack and timeline come from the [build plan](build-plan.md); this doc only breaks them into tasks.

## Progress

| Stage                          | Done | Total | Gate |
| ------------------------------ | ---- | ----- | ---- |
| 0 — Foundations & test harness | 11   | 13    | Open |
| 1 — Import & view              | 0    | 9     | Open |
| 2 — Actions & notes            | 0    | 8     | Open |
| 3 — Team mode                  | 0    | 9     | Open |
| 4 — Write-back sync            | 0    | 9     | Open |
| 5 — Communication              | 0    | 7     | Open |
| 6 — Reporting & launch         | 0    | 8     | Open |

**Next up:** Stage 0 has two tasks left and both wait on accounts only the owner can create: 0.5 (GitHub repo, Vercel) and 0.13 (staging). Meanwhile Stage 1 can start with 1.2, 1.4 and 1.1. What was happening last is in [progress-log.md](progress-log.md).

## How to use this doc

Work top to bottom: task numbers are the build order, and a task is done only when its test passes, not when the code is written.

- **IDs** like 1.4 mean stage 1, task 4. Use them in branch names and commit messages (`feat/1.4-import-job`).
- **Needs** lists the tasks that must be finished first. Anything without a blocker can be picked up early.
- **Test** says how to prove the task works, and that test goes into the repo with the task.
- **Status** is one of `To do`, `In progress`, `Blocked`, `Done`. Update it in the same pull request as the work, and update the Progress table above.
- **Gate** at the end of each stage is a checklist to run before starting the next stage.

### Picking up a task

1. Find the first task that is `To do` and whose **Needs** are all `Done`.
2. Set it to `In progress` with your name, e.g. `In progress (Ali)`, so nobody else takes it.
3. Branch as `feat/<id>-<short-name>`, build it, and add the test from the **Test** column.
4. Run `npm run lint`, `npm run typecheck` and `npm test` (plus the integration or E2E layer once they exist).
5. Set it to `Done` and open a pull request.

If you get stuck on something outside the code (an account, a tool, a decision), set the task to `Blocked`, say why in a note under the stage table, and move to another task whose needs are met.

## Testing built in

Every feature runs and can be tested on your own laptop with fake leads and fake Google, Microsoft, email and phone services, so you never need real accounts or real customers to check your work. Real services are switched on per environment.

### What makes it testable

| Piece                      | What it lets you do                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local stack (Supabase CLI) | Run Postgres, sign-in and live updates on your machine                                                                                                                     |
| Provider switch            | Every outside service sits behind an interface (`SheetProvider`, `EmailProvider`, `CallProvider`, `Clock`) with a fake version; `PROVIDERS=fake` uses the fakes everywhere |
| Fake sheet                 | An in-memory spreadsheet you can edit, sort and delete rows in from a test or the dev panel, to test sync without Google                                                   |
| Fake inbox and dialer      | Sent emails and placed calls land in a dev-only page instead of reaching anyone                                                                                            |
| Fake clock                 | Jump time forward to fire callback reminders and claim timeouts instantly                                                                                                  |
| Seed script                | Fill the database with realistic leads, reps and history, including messy phones and duplicates                                                                            |
| Fixture files              | Sample .xlsx and .csv files with known problems (blank rows, merged cells, dates, Urdu text, 50k rows)                                                                     |
| Dev login                  | Sign in as any seeded user and role in one click (dev and staging only)                                                                                                    |
| Dev tools panel            | Reset and reseed data, run a sync now, see the job queue, edit the fake sheet, move the clock                                                                              |
| Feature flags              | Ship unfinished work hidden, turn it on per workspace to test on staging                                                                                                   |
| Simulator                  | Scripted reps clicking at the same time, to prove no edits are lost and no lead is handed out twice                                                                        |

### Test layers

- **Unit** (Vitest): pure logic such as phone cleanup, column guessing, sync diffing. Runs in seconds.
- **Integration** (Vitest + local Postgres): API routes and database rules, each test in its own rolled-back transaction.
- **End-to-end** (Playwright): real browser clicks through real screens, including several users at once and a phone-sized screen.
- **Simulation:** many reps at once for several minutes; runs nightly in CI.
- **Manual checklist:** each stage gate below, run on staging before moving on.

### Environments

| Environment                | Data                               | Outside services         |
| -------------------------- | ---------------------------------- | ------------------------ |
| Local                      | Seed data                          | Fakes                    |
| Preview (per pull request) | Seed data                          | Fakes                    |
| Staging                    | Seed data plus your own test sheet | Real, with test accounts |
| Production                 | Real leads                         | Real                     |

### Commands

Commands marked _planned_ arrive with the task in brackets.

```bash
npm run dev                                # web app
npm test                                   # unit tests
npm run lint                               # ESLint
npm run typecheck                          # TypeScript
npm run format                             # Prettier (format:check in CI)
npm run db:start                           # local Postgres, auth, realtime (Docker)
npm run env:local                          # write .env.local from the running stack
npm run db:stop                            # stop the local stack
npm run db:reset                           # wipe, migrate and seed the local database
npm run db:generate                        # write a new migration from src/db/schema.ts
npm run db:migrate                         # apply pending migrations
npm run test:int                           # integration tests (needs the local stack)
npm run test:e2e                           # Playwright browser tests (starts the app if it isn't running)
npm run seed -- --leads 5000 --reps 5      # replace local data with seed data (db:reset does this too)
npm run fixtures                           # rewrite the sample files in fixtures/ (-- --big adds the 50k CSV)
npm run worker                             # background jobs (health check on http://localhost:3001/health)
npm run simulate -- --reps 10 --minutes 5  #                                   (planned, 3.9)
```

## Stage 0 — Foundations and test harness

The testing tools are built first, before any feature, so every later task can be proven as it lands.

| #    | Task                                                                                                                     | Needs     | Test                                                                  | Status  |
| ---- | ------------------------------------------------------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------- | ------- |
| 0.1  | Create the repo: Next.js, TypeScript, ESLint, Prettier, folder layout by module (import, leads, sync, comms, reports)    | —         | `npm run dev` opens a blank app                                       | Done    |
| 0.2  | Local stack with Supabase CLI; `.env.example` with every variable                                                        | 0.1       | App connects to local Postgres and auth                               | Done    |
| 0.3  | Drizzle setup and first migration: workspaces, users, memberships                                                        | 0.2       | Migration runs on an empty database and `db:reset` rebuilds it        | Done    |
| 0.4  | Test tooling: Vitest unit, integration runner on local Postgres with rollback per test, Playwright                       | 0.3       | One sample test of each kind passes                                   | Done    |
| 0.5  | CI on GitHub Actions: lint, type check, all test layers on every pull request, preview deploys                           | 0.4       | A pull request shows green checks and a preview link                  | Blocked |
| 0.6  | Provider interfaces and fakes: `SheetProvider`, `EmailProvider`, `CallProvider`, `Clock`; `PROVIDERS` switch             | 0.1       | Unit tests run against each fake                                      | Done    |
| 0.7  | Sign-in with Google and Microsoft, plus dev login as any seeded user                                                     | 0.2       | E2E: sign in as admin, manager and rep                                | Done    |
| 0.8  | Workspaces, invites and role checks on every route                                                                       | 0.3, 0.7  | Integration: a rep is refused on admin routes                         | Done    |
| 0.9  | Core schema: leads (with version and custom), activities, notes, tasks, sources, source links, sync jobs, sync conflicts | 0.3       | Integration: constraints reject bad rows; activities can't be updated | Done    |
| 0.10 | Seed script and fixture files (messy phones, duplicates, odd sheets)                                                     | 0.9       | `db:reset` twice gives the same clean data                            | Done    |
| 0.11 | Background worker with pg-boss, and a job view in the dev panel                                                          | 0.3       | A test job runs, retries once on failure, shows in the panel          | Done    |
| 0.12 | Dev tools panel (reset, reseed, move clock) and feature flags                                                            | 0.6, 0.10 | Panel only loads outside production                                   | Done    |
| 0.13 | Staging on Vercel + Supabase + Railway, error tracking with Sentry                                                       | 0.5       | A thrown test error shows up in Sentry from staging                   | To do   |

**Notes**

- **0.1:** Next.js 16 app in `src/app`; one folder per module in `src/modules/`; Prettier and ESLint (with `eslint-config-prettier`) set up. `npm run lint`, `npm run typecheck`, `npm run build` and `npm run format:check` all pass.
- **0.2:** the Supabase CLI is a dev dependency (`npx supabase`) and `supabase/config.toml` is committed. `npm run db:start` starts the stack in Docker, and `npm run env:local` fills `.env.local` from it; `.env.example` lists every variable. `GET /api/health` (`src/app/api/health/route.ts`) checks Postgres and Auth and returns 503 with the reason when either is down; it returns `"ok": true` against the local stack. The failure paths are unit-tested in `src/lib/health.test.ts`.
- **0.3:** the schema is in `src/db/schema.ts` and the SQL migrations are in `drizzle/` (written by `npm run db:generate`, never by hand). `npm run db:reset` wipes the local database and applies them. `src/db/migrations.int.test.ts` migrates a brand-new empty database and checks the tables and constraints; run it with `npm run test:int`. Row-level security is on for every table so Supabase's public data API can't read them; the app connects as the database owner. `users.id` is the Supabase Auth user id; 0.7 fills the table on sign-in.
- **0.4:** three layers, one sample of each passing. Unit: `npm test` (`src/**/*.test.ts`). Integration: `npm run test:int` (`src/**/*.int.test.ts`) rebuilds a separate `leadline_test` database from the migrations, then gives each test a `db` that is rolled back afterwards; import `test` from `src/test/db.ts`, and use `rejectedBy()` to assert that a constraint refuses a write. Feature code takes the database as an argument (`Db` from `src/db`) so tests can pass that transaction in. End-to-end: `npm run test:e2e` runs the Playwright specs in `e2e/`.
- **0.5 blocked:** the workflow is written (`.github/workflows/ci.yml`: lint, types, format, unit, then integration and E2E against the Supabase stack) but has never run, because the repo has no GitHub remote yet. To unblock: create the GitHub repo and push, then connect the repo to Vercel for preview links. Done when a pull request shows green checks and a preview link.
- **0.6:** the interfaces and fakes are in `src/providers/`, with unit tests in `src/providers/providers.test.ts`. `createProviders()` reads `PROVIDERS`. The real providers throw an error that names the task that will build them (1.7, 5.1, 5.5).
- **0.7:** `/login` has Google and Microsoft buttons (shown only when the Supabase project has that provider switched on) and, outside production, a dev login that signs in as any user in one click. `src/proxy.ts` keeps the session fresh and sends signed-out visitors to `/login` (401 on API routes); the rules are in `src/lib/auth/route-access.ts`. Pages get the user with `requireUser()` from `src/lib/auth/session.ts`. `e2e/sign-in.spec.ts` signs in as admin, manager and rep. Real Google and Microsoft sign-in can't run locally without OAuth credentials; they are switched on and checked on staging (0.13 and the stage gate).
- **0.8:** a new user lands on `/welcome` to join a workspace they were invited to or create one (becoming its admin). Admins manage the team at `/settings/team`: invite by email with a role, withdraw an invite, remove a member. Invites don't send email yet (system email arrives in Stage 5); the invited person signs in with that address and joins. The code is in `src/modules/workspaces/`. Every protected action starts with `requireRole(user, "admin" | "manager" | "rep")` from `src/lib/auth/roles.ts`, inside the service function, so it holds however the function is reached. `service.int.test.ts` proves reps and managers are refused on the admin functions; `e2e/team.spec.ts` covers the pages.
- **0.9:** all tables are in `src/db/schema.ts`; `src/db/schema.int.test.ts` proves the constraints. Rules the database enforces: phones are E.164 and emails lowercase; a child row (activity, note, task, source link, sync job, conflict) can't point at a lead or source in another workspace; `activities` refuses every UPDATE (trigger in the `activities_append_only` migration); a lead has at most one open callback; one open sync conflict per cell. The rep double-booking rule is task 3.7. Lead `status` is plain text until 2.2 adds the editable pipeline.
- **0.10:** `src/db/seed.ts` builds one workspace (admin, manager, reps as `admin@leadline.test`, `manager@leadline.test`, `rep1@leadline.test`...), a linked sheet, and leads in four countries with history, about 3% duplicates and some missing phones. The same options always give identical rows, and `npm run seed` prints a data fingerprint to compare. Sample files are in `fixtures/` (see its README); they are written by `npm run fixtures` from `src/test/fixture-files.ts`, which also holds the row counts tests should expect.
- **0.11:** jobs are defined in `src/jobs/index.ts` (add an entry to `jobs`), queued with `enqueue()` from the web app, and run by `npm run worker` (`scripts/worker.mts`). The queue is pg-boss, in its own `pgboss` schema. `src/jobs/jobs.int.test.ts` runs a test job, checks it is retried once after a failure, and checks it shows in the job list; `e2e/dev-tools.spec.ts` checks the same in the panel.
- **0.12:** the panel is at `/dev` (link on the home page): reset and reseed, move the fake clock, run test jobs and see the queue, and switch feature flags for your workspace. In production the proxy answers 404 for `/dev` and `/api/dev`, the actions refuse to run, and the dev login is gone; `src/lib/auth/route-access.test.ts` and `src/lib/env.test.ts` prove it. `APP_ENV` (`local`, `preview`, `staging`, `production`) decides; a production build with no `APP_ENV` counts as production. The fake clock follows real time plus an offset stored in the `dev_state` table, so the web app and the worker jump together (`src/lib/dev/clock.ts`); app code reads time from `getProviders().clock`. Flags are declared in `src/lib/flags.ts` and checked with `isEnabled()`. Later tasks add the fake sheet editor, fake inbox and fake dialer to this panel.

**Gate**

- [ ] CI is green on main
- [ ] Staging sign-in works for all three roles
- [ ] `db:reset` and the seed run cleanly on a fresh laptop following the README

## Stage 1 — Import and view

Get leads in and on screen; Google Sheets is read-only in this stage, and is built against the fake sheet before the real one.

| #   | Task                                                                                                                                                                                                          | Needs          | Test                                                                                                                                                  | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1.1 | File upload to storage with size and type limits                                                                                                                                                              | 0.8            | Integration: fixture files upload; a 200 MB file is refused                                                                                           | To do  |
| 1.2 | Parsers: ExcelJS for .xlsx (pick a tab, find the header row), Papa Parse streaming for CSV                                                                                                                    | 0.10           | Unit: every fixture parses to the expected rows                                                                                                       | To do  |
| 1.3 | Import job in the worker with progress shown in the UI                                                                                                                                                        | 1.1, 1.2, 0.11 | Integration: 50k-row fixture imports without timing out                                                                                               | To do  |
| 1.4 | Phone and email cleanup (libphonenumber-js, default country set per workspace and per import; a country column on the sheet overrides it; numbers that can't be resolved are flagged for review, not guessed) | 0.9            | Unit: table of messy inputs from several countries (local and international formats) to expected outputs, plus ambiguous numbers that must be flagged | To do  |
| 1.5 | Column-mapping wizard with auto-guess; unknown columns saved as custom fields                                                                                                                                 | 1.3            | E2E: map a fixture, re-import reuses the mapping                                                                                                      | To do  |
| 1.6 | Duplicate detection on phone and email, with a merge review screen                                                                                                                                            | 1.4            | Integration: seeded duplicates are flagged, merge keeps all history                                                                                   | To do  |
| 1.7 | Google Sheets read through `SheetProvider`: fake first, then real via shared service account                                                                                                                  | 1.5, 0.6       | Integration on the fake; manual on staging with a test sheet                                                                                          | To do  |
| 1.8 | Lead list: virtualized table, server-side paging, search, filters, sort, column picker, saved views                                                                                                           | 0.9, 0.10      | E2E on 5k seeded leads; scroll and filter time measured on 50k                                                                                        | To do  |
| 1.9 | Lead page: all fields, custom fields, source info                                                                                                                                                             | 1.8            | E2E: open a lead from the list and see every mapped field                                                                                             | To do  |

**Gate**

- [ ] Every fixture file imports with the right row count
- [ ] A real test Google Sheet imports on staging
- [ ] The list stays smooth on 50k seeded leads

## Stage 2 — Actions and notes

Every action goes through one activity service, so later stages (team mode, sync, calling) plug into one place instead of five.

| #   | Task                                                                               | Needs         | Test                                                                              | Status |
| --- | ---------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------- | ------ |
| 2.1 | Activity service: write the activity and update lead fields in one transaction     | 0.9           | Integration: a failed field update leaves no activity behind                      | To do  |
| 2.2 | Status pipeline and call outcomes, editable by admins                              | 2.1           | Integration: a rep can't edit them; renaming a status keeps old activity readable | To do  |
| 2.3 | Call flow: `tel:` link, quick outcome form, auto-update status and last contacted  | 2.1, 1.9      | E2E: log a "No answer" call and see it on the lead                                | To do  |
| 2.4 | Email flow: `mailto:` link and a log-email form                                    | 2.1, 1.9      | E2E: log an email and see it on the lead                                          | To do  |
| 2.5 | Notes: add, edit your own, soft delete                                             | 2.1           | Integration: a rep can't edit another rep's note                                  | To do  |
| 2.6 | Activity timeline on the lead page                                                 | 2.3, 2.4, 2.5 | E2E: actions show newest first with author and time                               | To do  |
| 2.7 | Callbacks: due time stored in the lead's timezone, "Due today" and "Overdue" views | 2.1, 0.6      | Integration with the fake clock: a callback moves to Overdue when time passes     | To do  |
| 2.8 | Phone-sized layout for the lead page and call flow                                 | 2.6           | E2E on a phone viewport: log a call without horizontal scrolling                  | To do  |

**Gate**

- [ ] Signed in as a seeded rep, work 30 leads in a row on staging without leaving the CRM
- [ ] The same run works on a real phone
- [ ] MVP: one rep can work leads

## Stage 3 — Team mode

The concurrency rules are enforced in the database and proven by the simulator, not by clicking around and hoping.

| #   | Task                                                                                                      | Needs    | Test                                                                                         | Status |
| --- | --------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------- | ------ |
| 3.1 | Lead assignment: bulk assign, round-robin on import                                                       | 1.3, 0.8 | Integration: 100 imported leads split evenly across 4 reps                                   | To do  |
| 3.2 | Access rules: reps see only their own leads, managers see their team (Postgres row-level security)        | 3.1      | Integration per role: a rep's list never shows other reps' leads                             | To do  |
| 3.3 | Field-level save API with version check; a clash returns 409 with who changed what                        | 2.1      | Integration: two saves to the same field, the second gets 409; different fields both succeed | To do  |
| 3.4 | Conflict prompt in the UI: keep mine or take theirs                                                       | 3.3      | E2E with two browser sessions editing one lead                                               | To do  |
| 3.5 | Live updates on list and lead page, and presence ("Ali is on this lead")                                  | 3.3      | E2E: a change in one browser appears in the other without reload                             | To do  |
| 3.6 | "Next lead" call queue with `FOR UPDATE SKIP LOCKED`; claims expire after idle time                       | 3.2, 0.6 | Integration: 20 parallel requests get 20 different leads; fake clock expires a claim         | To do  |
| 3.7 | Callback double-booking blocked by an exclusion constraint                                                | 2.7      | Integration: an overlapping callback for the same rep is rejected                            | To do  |
| 3.8 | Audit log view and undo for field changes                                                                 | 3.3      | E2E: undo restores the old value and logs the undo                                           | To do  |
| 3.9 | Simulator script: N reps doing random actions for M minutes, then checks for lost edits and double claims | 3.3, 3.6 | Runs nightly in CI and fails on any lost edit                                                | To do  |

**Gate**

- [ ] `npm run simulate -- --reps 10 --minutes 5` passes three runs in a row
- [ ] Two real people on staging work the same list for 30 minutes with no clashes they couldn't resolve

## Stage 4 — Write-back sync

The whole sync engine is built and tested against the fake sheet; the real Google and Microsoft providers come last and only have to pass the same tests.

| #   | Task                                                                                           | Needs     | Test                                                                                                  | Status |
| --- | ---------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------- | ------ |
| 4.1 | Sync engine core: add hidden `crm_id` column, hash each row, diff sheet against CRM            | 1.7, 2.1  | Unit and integration on the fake sheet: sorted, inserted and deleted rows still match the right leads | To do  |
| 4.2 | Outbound queue: one job at a time per sheet, batched writes, retry with backoff on rate limits | 4.1, 0.11 | Integration: the fake sheet returns rate-limit errors and every write still lands once                | To do  |
| 4.3 | Inbound changes: periodic check plus change notifications                                      | 4.1       | Integration: an edit in the fake sheet shows on the lead                                              | To do  |
| 4.4 | Conflicts: pause that cell's sync, add to manager review queue, notify the manager             | 4.2, 4.3  | Integration: edit the same cell on both sides; neither value is overwritten until a manager picks     | To do  |
| 4.5 | Write-back mapping screen: which CRM fields go to which columns, add missing columns           | 4.2       | E2E: map "Status" and "Last note", log a call, see both in the fake sheet                             | To do  |
| 4.6 | Sync status screen: last synced, errors, "Sync now"                                            | 4.2, 4.3  | E2E: a forced error shows on the screen with a retry button                                           | To do  |
| 4.7 | Real Google provider: user OAuth and service-account options                                   | 4.1–4.4   | The 4.1–4.4 tests rerun against a real test sheet on staging                                          | To do  |
| 4.8 | Real Microsoft Graph provider for Excel on OneDrive for Business / SharePoint                  | 4.1–4.4   | Same tests against a real test workbook on staging                                                    | To do  |
| 4.9 | "Download updated file" for uploaded .xlsx and CSV, keeping original columns                   | 4.1       | Integration: download, re-import, and get the same leads with no duplicates                           | To do  |

**Gate**

- [ ] Chaos check on staging: while two reps log calls, sort, insert and delete rows in the real sheet; nothing lands on the wrong row
- [ ] A deliberate both-sides edit reaches the manager queue
- [ ] Team beta

## Stage 5 — Communication

Email and calling use the providers stubbed in Stage 0, so the fake inbox and fake dialer cover everything until the real accounts are connected.

| #   | Task                                                                                   | Needs    | Test                                                             | Status |
| --- | -------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------- | ------ |
| 5.1 | Send email from the rep's Gmail or Outlook through `EmailProvider`                     | 2.4, 0.6 | Integration: a send lands in the fake inbox and logs an activity | To do  |
| 5.2 | Email templates with merge fields (name, company, any custom field)                    | 5.1      | Unit: missing fields fall back cleanly, never send "{name}"      | To do  |
| 5.3 | Log replies to the matching lead by thread and address                                 | 5.1      | Integration: a fake reply attaches to the right lead             | To do  |
| 5.4 | Do-not-contact and unsubscribe flags block sends and calls                             | 5.1, 2.3 | Integration: a flagged lead can't be emailed or queued           | To do  |
| 5.5 | Browser calling with Twilio Voice through `CallProvider`                               | 2.3, 0.6 | Fake dialer in E2E; Twilio test credentials on staging           | To do  |
| 5.6 | Auto call logging from Twilio status updates; optional recording with a consent prompt | 5.5      | Integration: a fake "completed" event logs duration and outcome  | To do  |
| 5.7 | Callback reminders in-app and by email                                                 | 2.7, 5.1 | Fake clock: a reminder fires 10 minutes before the callback      | To do  |

**Gate**

- [ ] On staging, one real email and one real call log themselves with no manual entry
- [ ] A do-not-contact lead is blocked in both

## Stage 6 — Reporting and launch

The last stage is mostly hardening: proving it holds up under load, failure and outside review before real teams depend on it.

| #   | Task                                                                                   | Needs    | Test                                                                             | Status |
| --- | -------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------- | ------ |
| 6.1 | Dashboards: calls per rep per day, leads by status, conversion by source               | 2.6, 3.1 | Integration: numbers on seeded data match a hand count                           | To do  |
| 6.2 | Export and delete one lead's data on request                                           | 2.6      | Integration: after delete, no row anywhere still holds the lead's phone or email | To do  |
| 6.3 | Backups and a restore drill                                                            | 0.13     | Restore last night's backup into a scratch database and open it                  | To do  |
| 6.4 | Rate limiting, security review (access rules, OAuth scopes, secrets), dependency audit | 3.2      | Checklist signed off; access-rule tests rerun                                    | To do  |
| 6.5 | Load test: 50k leads, 25 simulated reps                                                | 3.9      | Simulator passes and pages stay responsive                                       | To do  |
| 6.6 | Submit Google OAuth verification and Microsoft publisher verification                  | 4.7, 4.8 | Submission accepted for review                                                   | To do  |
| 6.7 | Onboarding flow and help pages                                                         | 1.5, 4.5 | A new person imports a sheet and logs a call with no help                        | To do  |
| 6.8 | Pilot week with the first outside team; fix what blocks them                           | 6.1–6.7  | No blocking issues open at the end of the week                                   | To do  |

**Gate**

- [ ] Pilot team finishes a full week on the product
- [ ] Restore drill passed
- [ ] Launch
