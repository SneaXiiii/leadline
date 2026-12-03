# Leadline — instructions for Claude Code

Leadline is a CRM for leads and customers. Phase 1 is **local-first**: it runs on the developer's laptop, core features only, for 4 staff and for demos. Hosting and integrations (email, WhatsApp, calling, transcription) come later and are **out of scope** until `docs/PLAN.md` says otherwise.

## How to work

1. Read `docs/PLAN.md`. Work on the **current stage only** (the first stage with unticked tasks).
2. Before writing code for a stage, post a short plan: the files you'll add or change, the migrations, the tests.
3. Build task by task, in ID order. Each task ships with its test. A task is done only when its acceptance check passes.
4. After each task: run `pnpm check`. Fix anything red before moving on.
5. Tick the task's checkbox in `docs/PLAN.md` and commit with a Conventional Commit that names the task ID, e.g. `feat(2.4): contact list view`.
6. At the end of a stage, run the stage's **Gate** checklist and report the results. Stop there and wait for the go-ahead before starting the next stage.

**Ask before you:** add a dependency that isn't in the stack below, change a schema convention, edit an applied migration, delete data, or build anything listed as "Not in this stage".

## Stack (pinned)

| Area                            | Choice                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Runtime                         | Node.js 26 LTS, pnpm workspaces, Turborepo                                                                                |
| Language                        | TypeScript 5.x, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`                                        |
| App                             | Next.js 16 (App Router), React 19                                                                                         |
| UI                              | Tailwind CSS 4, shadcn/ui (Radix), TanStack Table + TanStack Virtual, React Hook Form                                     |
| Client data                     | tRPC v11 + TanStack Query                                                                                                 |
| Validation                      | Zod (one schema for forms, API input and DB checks)                                                                       |
| Database, auth, files, realtime | Supabase CLI local stack (Docker)                                                                                         |
| ORM and migrations              | Drizzle ORM 0.45.x + drizzle-kit (stable line, not the 1.0 RC)                                                            |
| Jobs                            | pg-boss, running inside the app's Node process in Phase 1                                                                 |
| Import / export                 | ExcelJS (.xlsx), Papa Parse (CSV)                                                                                         |
| Phones                          | libphonenumber-js                                                                                                         |
| IDs                             | UUIDv7 generated in the app                                                                                               |
| Logging                         | pino (redact personal data)                                                                                               |
| Tests                           | Vitest (unit, integration against local Postgres), Playwright + axe-core (end-to-end)                                     |
| Lint and format                 | ESLint flat config (typescript-eslint strict type-checked, react-hooks, jsx-a11y), Prettier, dependency-cruiser, lefthook |
| Fake data                       | @faker-js/faker (seed only — never real customer data)                                                                    |

## Repository layout

```text
apps/web/            Next.js app: pages, tRPC router, route handlers
packages/core/       domain services, permissions, activity service, outbox, provider interfaces
packages/db/         Drizzle schema, SQL migrations, RLS policies, seed
packages/ui/         shared components
packages/testing/    factories, fixtures (sample .xlsx/.csv), helpers
packages/config/     eslint, tsconfig, prettier presets
packages/modules/    empty in Phase 1 (placeholder README only)
docs/                PLAN.md, adr/, runbooks/
```

**Dependency rules (enforced by dependency-cruiser in CI):** `apps/*` may import anything below. `core` imports only `db`; it never imports `next`, React or any module. Only `db` talks to Postgres. Modules may import `core` and `db`, never each other.

## Code rules

- Business logic lives in `packages/core` services. Route handlers and tRPC procedures parse input, call one service, return the result.
- Validate with Zod at every boundary: HTTP input, env vars at startup, imported files.
- Every business table has `workspace_id`, `created_at`, `updated_at`, `created_by`, `updated_by`, and `version` where people edit it. Row-level security is enabled and forced on every table, with a policy and a test.
- Timestamps are `timestamptz` (UTC). Money is integer minor units + currency code. Phones are stored in E.164.
- Interactions (the timeline) are append-only.
- Migrations are forward-only; never edit an applied one.
- Errors are typed `AppError` subclasses (`NotFound`, `Forbidden`, `Conflict`, `Validation`) mapped in one place. No silent catches.
- No `any`, no `console` (use the logger), no secrets in the repo (`.env.local` is git-ignored; `.env.example` lists every variable).
- Accessible UI: keyboard reachable, labelled inputs, visible focus. Works at 360 px wide.
- File names `kebab-case.ts`; types `PascalCase`; DB `snake_case`.

## Commands

```bash
pnpm install
pnpm db:start          # supabase start (Docker must be running)
pnpm db:reset          # wipe local DB, run migrations, load seed
pnpm dev               # app on http://localhost:3000
pnpm check             # lint + typecheck + unit + integration tests
pnpm test:e2e          # Playwright end-to-end
pnpm demo              # production build bound to the local network, seeded demo data
```

Keep these script names working; add new scripts rather than renaming them.

## Definition of done (every task)

- Acceptance check in `docs/PLAN.md` passes; `pnpm check` is green.
- New tables have RLS policies with tests; new routes have permission tests.
- UI changes have an end-to-end test with an axe check.
- No personal data in logs.
- The plan's checkbox is ticked and the commit names the task ID.
