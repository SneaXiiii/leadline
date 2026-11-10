# Leadline — Progress log

A running log of the build, newest entry first, so anyone (or a new AI session) can pick up where the last one stopped. The task list with statuses is [tasks.md](tasks.md); this file adds what was happening at the time, what is half-done, and what is waiting on a person.

## How to resume

1. Read the **Current state** section below, then the Stage 0 notes in [tasks.md](tasks.md).
2. Start the stack: Docker Desktop running, then `npm run db:start`, `npm run env:local`, `npm run db:reset`.
3. Check everything is green: `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test`, `npm run test:int`, `npm run test:e2e`.
4. Continue with the item under **In progress**, or the first `To do` task whose needs are `Done`.

## Current state (update this section every checkpoint)

_Last updated: Nov 10, 2026, evening._

**Done and tested (all marked in tasks.md):** 0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9, 0.10, 0.11, 0.12. Stage 0 is 11 of 13.

**In progress:** nothing half-done. All checks were green at this point: lint, typecheck, format, 37 unit tests, 52 integration tests, 13 E2E tests, production build.

**Blocked on a person:**

- 0.5 (CI): `.github/workflows/ci.yml` is written but has never run. Needs a GitHub repo to push to, and the repo connected to Vercel for preview links. The GitHub CLI (`gh`) is not installed on this machine.
- 0.13 (staging): needs Vercel, Supabase (hosted), Railway and Sentry accounts. Also where real Google and Microsoft sign-in get switched on (OAuth client IDs and secrets); locally only the dev login works.
- Git: all Stage 0 work is committed as `b6557e5` on branch `feat/stage-0-foundations` (`main` has no commits yet). Not pushed: there is no remote.

**Owner's next steps (to unblock 0.5 and 0.13):**

1. GitHub: the GitHub CLI is installed (restart the terminal so `gh` is found). Run `gh auth login`, then `gh repo create leadline --private --source . --remote origin`. Then push: `git push -u origin feat/stage-0-foundations`, and also push the same commit as `main` (`git push origin feat/stage-0-foundations:main`) so pull requests have a base. CI runs on the first pull request.
2. Vercel: import the GitHub repo at vercel.com for preview links (finishes 0.5).
3. Staging (0.13): create a hosted Supabase project, a Railway project for `npm run worker`, and a Sentry project; create Google and Microsoft OAuth clients and switch them on under Authentication > Providers in Supabase. Then give the next session the keys, as environment variables, never in the repo.

**Next:** Stage 1. Ready to start now: 1.2 (parsers, with ExcelJS already installed and Papa Parse to add), 1.4 (phone and email cleanup with libphonenumber-js; `fixtures/messy-phones.csv` has an Expected column to test against, and its expectations should be checked against the library), and 1.1 (file upload to Supabase storage). Then 1.3 (import job in the worker), 1.5, 1.6, 1.8, 1.9. 1.7 comes after 1.5.

## Decisions made along the way

- **Supabase CLI, not a hand-written Docker Compose file,** runs the local stack. It is the same containers with less to maintain, and `db:reset` and `env:local` depend on it.
- **Migrations are Drizzle's** (`drizzle/`, written by `npm run db:generate`). `supabase db reset` only wipes the database; `drizzle-kit migrate` then builds it. Custom SQL (the append-only trigger) goes in a `--custom` migration.
- **Row-level security is on for every table** with no policies, so Supabase's public data API can't read them. The app connects as the database owner. Task 3.2 adds real policies.
- **Feature code takes the database as an argument** (`Db` from `src/db`), so integration tests can pass a transaction that is rolled back. Services check the caller's role themselves (`requireRole`), so a test can call them as a rep and expect `ForbiddenError`.
- **Integration tests use their own database,** `leadline_test`, rebuilt from the migrations on every run. E2E tests use the dev database and undo their own changes.
- **Seed data is fully repeatable** (ids and timestamps included). `npm run seed` prints a fingerprint to compare.
- **Dev login creates the Supabase Auth account on first use,** with the same id as the seeded `users` row, then signs in with a one-time link. No passwords.
- **`APP_ENV`** (`local`, `preview`, `staging`, `production`) decides whether dev tools exist. If it is missing, a production build counts as production.
- **The running app's fake clock follows real time** plus an offset stored in the database, so the web app and the worker move together. Tests use `FakeClock`, which stands still.
- **Invites don't send email yet** (system email arrives in Stage 5). An invite whitelists an email address; the person signs in and joins from `/welcome`.
- **Next.js 16 specifics:** `src/proxy.ts` replaces middleware; `cacheComponents` is on, so anything reading the session sits inside `<Suspense>` and calls `connection()` first; server actions call `refresh()` after a change.

## Log

### Nov 10, 2026 (session 2)

- Recovered the previous session from its transcript after the Windows restart. Docker now runs.
- 0.2 done: local stack up, `/api/health` returns ok.
- 0.3 done: Drizzle, first migration, `db:reset`.
- 0.4 done: unit, integration (rollback per test) and Playwright layers.
- 0.5 written but blocked (no GitHub remote).
- 0.9 done: core schema with constraints and the append-only activities trigger.
- 0.10 done: seed script and fixture files.
- 0.7 built: Google and Microsoft buttons (shown only when the Supabase project has them enabled), dev login, session handling, proxy. E2E passes for admin, manager and rep.
- 0.8 built: create workspace, invite, accept, revoke, remove member, admin-only team page. Integration and E2E pass.
- 0.11 done: pg-boss queue, worker script, job list.
- 0.12 done: dev tools panel (reseed, clock, jobs, flags), hidden in production.
- Fixed along the way: two sign-ins as the same user at once could cancel each other's one-time link (dev login now retries), and sign-out ended the user's sessions in every browser (now only the current one).
- Added this log at the owner's request.
- Committed Stage 0 (`b6557e5`, branch `feat/stage-0-foundations`), set this repo's git author to Taha, installed the GitHub CLI.

### Nov 10, 2026 (session 1)

- Converted the two Word docs to Markdown in `docs/`.
- 0.1 done: Next.js 16 repo, module folders, lint and format.
- 0.6 done: provider interfaces and fakes.
- Installed the Supabase CLI, WSL 2 and Docker Desktop; a restart was needed before Docker could run.
