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

**Stage 0: 9 of 10 tasks done** (0.1–0.9). `pnpm check` is green (22 unit, 4 integration tests),
`pnpm test:e2e` is green (4 tests: desktop and 360 px, with axe), and a fresh clone works by
following the README alone.

**Waiting on the owner:**

- **0.10 (CI):** `.github/workflows/ci.yml` is written and its steps pass locally, but the
  acceptance check is "a pull request shows green checks". That needs this branch pushed to
  GitHub (`origin` is `SneaXiiii/leadline`) and a pull request opened. Then tick 0.10 and the
  CI half of the gate.
- **Gate sign-off:** the Stage 0 gate is otherwise met. Stage 1 starts only after the go-ahead.
- **Node.js 26:** the repo pins Node 26 LTS (`.nvmrc`, `engines`, CI). This laptop still runs
  Node 24.14, which works today but prints an engine warning. Install Node 26 when convenient.
- **WSL2:** the plan says to run inside WSL2 on Windows. This machine has no Linux distro, and
  everything (Docker, Supabase CLI, tests) runs natively on Windows without problems so far.

**Next:** Stage 1 (sign-in, workspaces and roles), after the gate is signed off.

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
- **Integration tests** use their own database, `leadline_test`, rebuilt from the migrations on
  every run; each test runs in a transaction that is rolled back.
- **Package boundaries** are dependency-cruiser rules in `.dependency-cruiser.cjs`, with a unit
  test (`packages/config/src/boundaries.test.ts`) proving each rule still fires.
- **Supabase's own SQL seed is off** (`supabase/config.toml`); seeding is task 1.7.

## Log

### Dec 4, 2026

- Read `leadline-phase1.zip` (README, CLAUDE.md, docs/PLAN.md) and made it the project's
  direction. Snapshotted the old uncommitted work (`8ca21a5`), branched `feat/phase1-stage-0`,
  removed the old app.
- Built Stage 0 tasks 0.1–0.9 and wrote 0.10's workflow. One commit per task.
- Verified the gate on a fresh clone: install, build, `db:start`, `db:reset`, `dev`, `check`,
  `test:e2e`.
