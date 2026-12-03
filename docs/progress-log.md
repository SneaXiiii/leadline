# Leadline — Progress log

A running log of the build, newest entry first, so anyone (or a new AI session) can pick up where
the last one stopped. The plan with checkboxes is [PLAN.md](PLAN.md); the rules are in
[CLAUDE.md](../CLAUDE.md). This file adds what was happening at the time, what is half-done, and
what is waiting on a person.

## How to resume

1. Read **Current state** below, then the current stage in [PLAN.md](PLAN.md).
2. Start Docker Desktop, then `pnpm install`, `pnpm db:start`, `pnpm db:reset`.
3. Check everything is green: `pnpm check`, then `pnpm test:e2e`.
4. Continue with the first unticked task of the current stage, or the item under **Waiting**.

## Current state (update this section every checkpoint)

_Last updated: Dec 4, 2026._

**Stage 0: done**, gate passed (CI green on PR #1, which is open for review).

**Stage 1: 7 of 7 tasks done** on branch `feat/phase1-stage-1` (PR #2, stacked on PR #1).
`pnpm check` is green (45 unit, 41 integration tests); `pnpm test:e2e` is green against both
the dev server and the production build (29 tests, desktop and 360 px, axe on every screen).
The gate's two checks are covered by `rls-coverage.int.test.ts` (every table has RLS enabled,
forced, and a policy) and `seed-roles.spec.ts` (each seeded role signs in and sees only what
it should); tick them once CI is green on PR #2.

**Waiting on the owner:**

- **Review and merge** PR #1 (Stage 0), then PR #2 (Stage 1).
- **WSL2:** the plan says to run inside WSL2 on Windows. This machine has no Linux distro, and
  everything (Docker, Supabase CLI, tests) runs natively on Windows without problems so far.

**Next:** Stage 2 (core records). Its kickoff asks for the schema to be posted for review before
writing migrations.

## Decisions made along the way

- **Phase 1 restart (Dec 4, 2026).** The project switched from the old plan (`docs/tasks.md`,
  `docs/build-plan.md`, single Next.js app on npm) to the local-first Phase 1 plan in
  `leadline-phase1.zip`. The old code, docs and fixtures were removed; they remain in git history:
  the old Stage 0 at `b6557e5` and the unfinished old Stage 1 import work at `8ca21a5` (branch
  `feat/stage-1-import-view`). Parsers, phone normalization, fixtures and the duplicate finder
  there are worth mining when Stages 2 and 4 arrive.
- **Postgres driver:** `postgres` (postgres.js) under Drizzle, used only in `packages/db`.
  Drizzle needs a driver and the stack table doesn't name one.
- **Tailwind 4 through `@tailwindcss/turbopack`**, the loader Next.js 16.5's own docs prescribe,
  instead of PostCSS.
- **One `.env.local` at the repo root.** `next.config.ts`, `drizzle.config.ts` and
  `vitest.config.ts` each load it. `.env.example` carries the Supabase CLI's fixed local-only
  keys, so `cp .env.example .env.local` is enough locally; `pnpm env:local` rewrites them from
  `supabase status` if they ever change.
- **Env validation runs when a server starts** (`next dev`, `next start`), not during
  `next build`, so a fresh clone builds before `.env.local` exists.
- **Log redaction** is two layers: pino `redact` paths for personal-data keys, plus a scrubber for
  phone numbers and email addresses inside any string (messages, printf args, error messages).
- **Integration tests run in the local Supabase database** (since 1.1; Stage 0 used a separate
  `leadline_test` database). Supabase's `auth` schema, roles and `auth.uid()` exist only
  there, and RLS can't be tested without them. Every test still runs in a transaction that is
  rolled back, so dev data is never changed. Tests that need "no workspaces" delete them inside
  their own transaction.
- **RLS applies to the app, not just Supabase's API.** `withUser(db, userId, fn)` runs `fn` in
  a transaction as the `authenticated` role with the user's JWT claims, so every policy holds
  for app queries. Services call it for anything a person does. System actions (first-run setup,
  accepting an invitation, the seed, dev login) run as the table owner, which bypasses RLS, and
  check what they need themselves.
- **Permissions:** one role -> actions map in `packages/core/src/permissions`; services call
  `assertCan`, and the tRPC middleware checks each procedure's declared `meta.permission`
  before input parsing (a procedure without one is refused). RLS policies mirror the same rules.
- **Pages that read the database before cookies call `await connection()`**, or `next build`
  prerenders them with build-time data (this bit /sign-in and /setup once).
- **Invitations** use Supabase's invite email with a custom template that links to
  `/auth/confirm?token_hash=…` (the server-side flow). People who already have an account get no
  email; they see the invitation on /welcome after signing in.
- **Seed:** fixed ids, password `leadline-demo` for every seeded user, created through the
  Supabase admin API. Logins are in `docs/runbooks/demo.md`.
- **Local Supabase config:** `site_url` is `http://localhost:3000` (cookies are per host), and
  the local rate limits are raised so repeated E2E runs aren't throttled.
- **Package boundaries** are dependency-cruiser rules in `.dependency-cruiser.cjs`, with a unit
  test (`packages/config/src/boundaries.test.ts`) proving each rule still fires.
- **Supabase's own SQL seed is off** (`supabase/config.toml`); seeding is task 1.7.

## Log

### Dec 4, 2026 (Stage 1)

- Installed Node.js 26.14.0 LTS. Pushed Stage 0, opened PR #1; CI passed (3m17s); ticked 0.10
  and the Stage 0 gate.
- Built Stage 1 tasks 1.1–1.7 on `feat/phase1-stage-1`, one commit per task.
- Found and fixed: /sign-in and /setup were prerendered at build time with build-time database
  state (caught by running the E2E suite against the production build).

### Dec 4, 2026 (Stage 0)

- Read `leadline-phase1.zip` (README, CLAUDE.md, docs/PLAN.md) and made it the project's
  direction. Snapshotted the old uncommitted work (`8ca21a5`), branched `feat/phase1-stage-0`,
  removed the old app.
- Built Stage 0 tasks 0.1–0.9 and wrote 0.10's workflow. One commit per task.
- Installed Node.js 26.14.0 LTS on this laptop (winget), replacing Node 24.
- Verified the gate on a fresh clone: install, build, `db:start`, `db:reset`, `dev`, `check`,
  `test:e2e`.
