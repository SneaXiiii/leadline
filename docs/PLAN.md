# Leadline — Phase 1 development plan (local-first)

Build the core CRM so it runs on one laptop, is usable daily by 4 staff, and can be demoed to others. Seven stages, in order. Each stage ends with a **Gate**: a checklist that must pass before the next stage starts.

- **In scope:** contacts, companies (accounts), leads, deals, support cases, custom fields, a timeline of every interaction, notes, tasks and callbacks, search, Excel/CSV/Google Sheets import, export, several people working at once.
- **Out of scope for Phase 1:** hosting, email sync, WhatsApp, calling, transcription, AI summaries, web forms, public API, OAuth sign-in. The data model leaves room for them (`channel_accounts`, `outbox_events`, `modules/`), but no code for them is written now.

Rules for working through this plan are in `CLAUDE.md`. Task IDs (`2.4`) go in branch names and commit messages.

---

## Before you start (one-time, by a person)

- [ ] Install Node.js 26 LTS, pnpm, Git, and Docker Desktop (on Windows, use WSL2 and run everything inside it).
- [x] Install the Supabase CLI.
- [x] Create an empty GitHub repository and clone it.
- [x] Copy `CLAUDE.md` to the repo root and this file to `docs/PLAN.md`, then commit.
- [x] Start Claude Code in the repo and paste the Stage 0 prompt below.

---

## Stage 0 — Scaffold, tooling and test harness

**Goal:** an empty app that runs, with every quality check working before any feature exists.

**Kickoff prompt:**

> Read CLAUDE.md and docs/PLAN.md. Start Stage 0. Post your plan first, then build tasks 0.1–0.10 in order, running `pnpm check` after each. Stop at the Stage 0 gate and report.

| #        | Task                                                                                                                              | Acceptance check                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [x] 0.1  | Monorepo: pnpm workspaces, Turborepo, layout from `CLAUDE.md`, shared tsconfig/eslint/prettier in `packages/config`               | `pnpm install` and `pnpm build` succeed on a clean clone                      |
| [x] 0.2  | Next.js 16 app in `apps/web` with Tailwind 4 and shadcn/ui; a placeholder home page                                               | `pnpm dev` serves http://localhost:3000                                       |
| [x] 0.3  | Supabase local stack (`supabase init`), scripts `db:start`, `db:stop`, `db:reset`                                                 | `pnpm db:start` then `pnpm db:reset` succeed                                  |
| [x] 0.4  | Drizzle in `packages/db` with a migrations folder and a first empty migration; SQL migrations allowed alongside generated ones    | `pnpm db:reset` applies migrations to an empty DB                             |
| [x] 0.5  | Environment validation with Zod at startup; `.env.example` with every variable; `.env.local` git-ignored                          | App refuses to start with a clear message when a variable is missing          |
| [x] 0.6  | Vitest unit + integration setup; integration tests run against local Postgres, each inside a rolled-back transaction              | Sample unit and integration tests pass                                        |
| [x] 0.7  | Playwright + axe-core setup                                                                                                       | Sample end-to-end test opens the home page and passes axe                     |
| [x] 0.8  | ESLint, Prettier, dependency-cruiser boundary rules, lefthook pre-commit; `pnpm check` runs lint + typecheck + unit + integration | A deliberate `import "next/server"` inside `packages/core` fails `pnpm check` |
| [x] 0.9  | pino logger with redaction; typed `AppError` classes and one error mapper                                                         | Unit test: a phone number in a log line is redacted                           |
| [x] 0.10 | GitHub Actions: on every pull request run `pnpm check` and `pnpm test:e2e` against a Supabase local stack in CI                   | A pull request shows green checks                                             |

**Not in this stage:** any business tables or screens.

**Gate**

- [x] Fresh clone → `pnpm install`, `pnpm db:start`, `pnpm db:reset`, `pnpm dev` works by following the README alone.
- [x] `pnpm check` and `pnpm test:e2e` are green locally and in CI.

---

## Stage 1 — Sign-in, workspaces and roles

**Goal:** people can sign in, belong to a workspace, and only see what their role allows. Row-level security is in place before any customer data exists.

**Kickoff prompt:**

> Stage 0 gate passed. Start Stage 1 from docs/PLAN.md. Post your plan, including every table, RLS policy and test you'll add, then build 1.1–1.7 in order. Stop at the gate.

| #       | Task                                                                                                                                   | Acceptance check                                          |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| [x] 1.1 | Tables: `workspaces`, `users` (profile linked to Supabase auth), `memberships` (role: admin, manager, member), `audit_log`. RLS on all | Integration: a user can't read another workspace's rows   |
| [x] 1.2 | Sign-in with email and password (Supabase auth); sign-out; session handling in Next.js                                                 | E2E: sign in, see the app shell, sign out                 |
| [x] 1.3 | Dev login: one-click sign-in as any seeded user, only when `NODE_ENV !== 'production'` and `DEMO_LOGIN=true`                           | E2E: dev login works; production build hides it           |
| [x] 1.4 | First-run setup: create a workspace and the first admin                                                                                | E2E: fresh DB → setup → admin lands on an empty dashboard |
| [x] 1.5 | Invite teammates by email (local Supabase mail viewer shows the invite) and set their role                                             | E2E: admin invites, invitee accepts, sees the workspace   |
| [x] 1.6 | Permission service in `core` (role → allowed actions); tRPC middleware that checks it on every procedure                               | Integration: a member is refused on admin-only procedures |
| [x] 1.7 | Seed script: one workspace, 4 users (1 admin, 1 manager, 2 members) with fixed passwords listed in `docs/runbooks/demo.md`             | `pnpm db:reset` gives a usable workspace                  |

**Not in this stage:** Google/Microsoft sign-in.

**Gate**

- [x] A CI test checks that every table has RLS enabled and at least one policy.
- [x] Each role signs in and sees only what it should.

---

## Stage 2 — Core records

**Goal:** the CRM works by hand: create, find, view and edit contacts, companies, leads, deals and cases.

**Kickoff prompt:**

> Stage 1 gate passed. Start Stage 2. Post the schema first (tables, columns, indexes, constraints, RLS) for my review before writing migrations. Then build 2.1–2.10 in order and stop at the gate.

| #        | Task                                                                                                                                                                               | Acceptance check                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [x] 2.1  | Schema: `accounts`, `contacts`, `leads`, `deals`, `cases`, `field_definitions`, `consents`; standard columns, `version`, soft delete, composite indexes led by `workspace_id`; RLS | Integration: constraints reject bad rows; soft-deleted rows are hidden                                     |
| [x] 2.2  | Phone and email normalization (`libphonenumber-js`); default country per workspace, overridable per record                                                                         | Unit: a table of messy inputs from several countries → expected E.164 output; unresolvable numbers flagged |
| [x] 2.3  | Core services for each record type (create, update, archive, get, list) with permission checks and audit-log entries                                                               | Integration: every write creates an audit entry with old and new values                                    |
| [x] 2.4  | List views: virtualized table, server-side cursor paging, search box, filters, sort, column picker; filters stored in the URL                                                      | E2E on 5,000 seeded contacts; filtering responds in under 1 second locally                                 |
| [x] 2.5  | Saved views per user (name a filter set, reopen it)                                                                                                                                | E2E: save a view, reload, reopen it                                                                        |
| [x] 2.6  | Detail pages with related records (contact → company, deals, cases)                                                                                                                | E2E: open a contact, navigate to its company and deals                                                     |
| [x] 2.7  | Quick-add dialogs for every record type, reachable from anywhere (keyboard shortcut + button)                                                                                      | E2E: create a contact, then a case on it, without leaving the page                                         |
| [x] 2.8  | Custom fields: admins define fields per object (text, number, date, picklist, yes/no); values validated on save and shown in forms, lists and filters                              | Integration: an invalid picklist value is refused                                                          |
| [x] 2.9  | Lifecycle stages on contacts; lead conversion (link to an existing contact by email/phone or create one, plus company and optional deal)                                           | Integration: converting a lead whose email exists links to that contact, no duplicate                      |
| [x] 2.10 | Deal pipelines and stages; case statuses and priorities; all editable by admins                                                                                                    | Integration: renaming a stage keeps existing records readable                                              |

**Not in this stage:** the timeline, imports, live updates.

**Gate**

- [x] Signed in as a member, create and update 20 records of mixed types with no errors.
- [x] Every screen works at 360 px wide and passes axe.

---

## Stage 3 — Timeline, notes, tasks and search

**Goal:** everything that happens with a customer is recorded on their timeline by hand, and anything can be found.

**Kickoff prompt:**

> Stage 2 gate passed. Start Stage 3. Post your plan, then build 3.1–3.8 in order and stop at the gate.

| #       | Task                                                                                                                                                       | Acceptance check                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [x] 3.1 | Schema: `interactions` (append-only, partitioned by month on `occurred_at`), `attachments`, `transcripts`, `tasks`, `outbox_events`; RLS                   | Integration: an interaction can't be updated or deleted by the app role                  |
| [x] 3.2 | Activity service: one transaction writes the interaction, updates the record's last-contacted fields, and adds an outbox event                             | Integration: a failure part-way leaves nothing behind                                    |
| [x] 3.3 | Manual logging: call (outcome, duration), email, WhatsApp message, meeting, note; available on every record type                                           | E2E: log each type; it shows on the timeline newest first with author                    |
| [x] 3.4 | Attachments to local Supabase storage (size and type checked by content); signed URLs for viewing                                                          | Integration: a disguised executable is refused                                           |
| [x] 3.5 | Transcript upload (.txt, .docx, .vtt, .srt) to a call; stored as plain text                                                                                | Integration: a .vtt file is saved as clean text linked to the call                       |
| [x] 3.6 | Tasks and callbacks in the contact's timezone; "Due today" and "Overdue" views; overlapping callbacks for the same person blocked by a database constraint | Integration with a fake clock: a callback becomes overdue; an overlapping one is refused |
| [x] 3.7 | Search across contacts, companies, notes and transcripts (Postgres full-text + `pg_trgm` for names)                                                        | Integration: a word that appears only in a transcript finds its contact                  |
| [x] 3.8 | Home dashboard: my tasks today, overdue callbacks, recently viewed records                                                                                 | E2E: a seeded user sees their own tasks only                                             |

**Not in this stage:** sending email or messages, calling, automatic transcription.

**Gate**

- [x] A seeded user runs a full "day" by hand: logs 10 calls, adds notes, schedules callbacks, finds a contact by a word in a transcript.

---

## Stage 4 — Import and export

**Goal:** bring lead sheets in cleanly, matched against what's already there, and get any view back out as a file.

**Kickoff prompt:**

> Stage 3 gate passed. Start Stage 4. Add the sample files to packages/testing/fixtures first, then build 4.1–4.9 and stop at the gate.

| #       | Task                                                                                                                                                                       | Acceptance check                                                                            |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [x] 4.1 | Fixture files: clean, messy (blank rows, merged headers, mixed date formats, odd phone formats, duplicates), 50,000-row CSV, multi-tab .xlsx                               | Files committed with a README describing each                                               |
| [x] 4.2 | Parsers: ExcelJS for .xlsx (pick tab, detect header row), Papa Parse streaming for CSV                                                                                     | Unit: each fixture parses to the documented row count                                       |
| [x] 4.3 | Google Sheets by share link: convert the link to its CSV export URL and fetch it; clear error if the sheet isn't shared by link                                            | Integration with a recorded response; manual check with a real shared sheet                 |
| [x] 4.4 | Upload with size and type limits; `imports` and `import_rows` tables                                                                                                       | Integration: oversized and wrong-type files are refused                                     |
| [x] 4.5 | Column-mapping wizard: choose target (lead or contact), auto-guess columns, map to custom fields, save the mapping for re-use                                              | E2E: map a fixture; re-importing it reuses the mapping                                      |
| [x] 4.6 | Matching by normalized phone and email: each row becomes new, update or skip                                                                                               | Integration: importing the same file twice updates, never duplicates                        |
| [x] 4.7 | Review screen before saving: counts and row-level preview of new / updated / skipped / errors                                                                              | E2E: an import with errors saves nothing until confirmed                                    |
| [x] 4.8 | Import runs as a pg-boss job with a progress bar; undo an import                                                                                                           | Integration: 50,000 rows import in under 5 minutes locally; undo restores previous values   |
| [x] 4.9 | Duplicate finder and merge screen (keeps both timelines); export any list view to .xlsx or .csv with chosen columns, with protection against spreadsheet formula injection | Integration: export then re-import changes nothing; a cell starting with `=` is neutralized |

**Not in this stage:** two-way sync with sheets (dropped by decision), the Google Sheets API.

**Gate**

- [x] Your real lead sheets import with the right counts and no duplicates. _(Dec 7, 2026: dry run of the owner's `Harrow_Leads.xlsx` in a rolled-back transaction: 32 rows, 32 new, 0 errors; the same sheet again: 32 skipped, no duplicates.)_
- [ ] **Milestone: the founding team can use Leadline daily on one machine.** _(Deferred by the owner on Dec 7, 2026; Stage 5 started.)_

---

## Stage 5 — Team mode

**Goal:** 4+ people work at the same time without losing edits, calling the same lead or double-booking.

**Kickoff prompt:**

> Stage 4 gate passed. Start Stage 5. Post your plan for conflict handling and the call queue first, then build 5.1–5.8 and stop at the gate.

| #       | Task                                                                                                                      | Acceptance check                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [x] 5.1 | Owners on every record; bulk assign; round-robin assignment on import                                                     | Integration: 100 imported leads split evenly across 4 people                           |
| [x] 5.2 | Members see their own records; managers see their team; admins see all (RLS + service checks)                             | Integration per role                                                                   |
| [x] 5.3 | Field-level saves with `version` check; a clash returns who changed what                                                  | Integration: same field twice → second is refused; different fields → both save        |
| [x] 5.4 | Conflict prompt in the UI: keep mine or take theirs                                                                       | E2E with two browser sessions on one record                                            |
| [x] 5.5 | Live updates and presence ("Sara is viewing") via Supabase Realtime                                                       | E2E: a change in one browser appears in the other without reload                       |
| [x] 5.6 | "Next lead" call queue using `SELECT … FOR UPDATE SKIP LOCKED`; claims expire after idle time                             | Integration: 20 parallel requests get 20 different leads; a fake clock expires a claim |
| [x] 5.7 | Audit history panel on each record, with undo for field changes                                                           | E2E: undo restores the old value and logs the undo                                     |
| [x] 5.8 | Simulator script: N users doing random work for M minutes, then checks for lost edits and double claims (`pnpm simulate`) | `pnpm simulate -- --users 10 --minutes 5` passes                                       |

**Gate**

- [x] Simulator passes three runs in a row.
- [ ] 4 people on 4 devices on the same network work the same list for 30 minutes with no unresolved clash.

---

## Stage 6 — Demo-ready

**Goal:** one command shows a convincing, safe demo to peers in the room or remotely.

**Kickoff prompt:**

> Stage 5 gate passed. Start Stage 6. Build 6.1–6.6 and stop at the gate.

| #       | Task                                                                                                                                                              | Acceptance check                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [ ] 6.1 | Demo seed: a realistic fictional company with ~2,000 contacts, companies, deals across stages, cases, and 3 months of timeline history (faker, fixed random seed) | `pnpm db:reset --demo` gives the same data every time    |
| [ ] 6.2 | `pnpm demo`: production build, demo seed, dev login on, bound to `0.0.0.0:3000`; prints the LAN URL                                                               | Peers on the same Wi-Fi open the printed URL             |
| [ ] 6.3 | Remote sharing guide: Cloudflare quick tunnel steps in `docs/runbooks/demo.md`; a visible "Demo data" banner whenever `DEMO_LOGIN=true`                           | Manual: a peer off-network opens the tunnel link         |
| [ ] 6.4 | Polish: empty states that say what to do next, loading skeletons, friendly error pages, keyboard shortcuts help                                                   | E2E + axe on every main screen                           |
| [ ] 6.5 | Basic reports page: leads by stage, activity per person this week, open cases by status (plain SQL views)                                                         | Integration: numbers match a hand count on the demo seed |
| [ ] 6.6 | README: what Leadline is, setup in under 30 minutes, demo instructions, a link to the seeded logins                                                               | A peer follows the README on their own laptop            |

**Gate**

- [ ] A 10-minute demo script in `docs/runbooks/demo.md` runs end to end without errors: import a sheet → work a lead → log a call → convert to customer → open a case → show reports.
- [ ] **Milestone: Phase 1 complete.**

---

## After Phase 1 (not now)

In order, when there are paying clients: free or cheap hosting (see the engineering design doc, "Phase 1: local-first, $0"), Google sign-in, backups, then modules one at a time — email, WhatsApp, calling, transcription, summaries — each with its own kill test.
