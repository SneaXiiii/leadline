# Leadline

A CRM for the whole customer life. Leadline holds leads and customers in one database and records every contact with them, from the first cold call to support years later, across calls, email and WhatsApp.

> **Status:** Building Phase 1, a local-first core CRM with no hosting and no integrations yet. See `docs/PLAN.md` for the stages.

---

## What it does

- **One record per person.** Contacts, the companies they belong to, their deals and their support cases, with custom fields for anything else you track.
- **One timeline.** Every call, email, WhatsApp message, meeting, note, recording and transcript sits on the contact it belongs to, whichever channel it came through.
- **Bulk import.** Excel, CSV and Google Sheets come in through a column-mapping wizard that matches rows to existing contacts, shows a review before saving, and can be undone.
- **Many ways in.** Manual entry anywhere in the app, inbound email and WhatsApp, web forms and an API.
- **Export anytime.** Any list or view to Excel, CSV or Sheets. Leadline is the system of record; spreadsheets are an input and an export, not a live sync.
- **Built for a team.** Many people at once, with no lost edits, no lead called twice and no customer answered by two people.

## Core first

Looking up and updating customer data must always work. Leadline is split into a **core** and optional **modules**:

| Core (always on)                        | Modules (optional, per workspace)      |
| --------------------------------------- | -------------------------------------- |
| Contacts, accounts, leads, deals, cases | Email (Gmail, Outlook)                 |
| Timeline, notes, tasks, callbacks       | WhatsApp (Meta Cloud API)              |
| Import and export                       | Calling and recording (Twilio)         |
| Search                                  | Transcription (English speech-to-text) |
| Users, roles, permissions, audit log    | AI summaries and action items          |
|                                         | Web forms, API, reports                |

How modules stay contained:

- Modules depend on the core; the core never imports module code, and the build checks this.
- Each module has an on/off switch. Off means hidden, not broken.
- The core hands work to modules through an outbox of events. If a module is down, its events wait and replay later.
- Incoming webhooks are saved before they're processed, so nothing is lost.
- Each outside call has a timeout, and a failing module pauses itself and shows as degraded.
- Everything a module automates can also be done by hand in the core, so the team keeps working.
- Every module has a "kill test": the core test suite must pass with the module switched off and with it failing.

## Channels

- **Email:** two-way sync with each person's Gmail or Outlook; send with templates; replies thread back.
- **WhatsApp:** one shared company number in a shared inbox to start, with a number per rep later (a setting, not a rebuild). Shows when the 24-hour reply window is open; outside it, only approved templates can be sent.
- **Calls:** browser dialer with automatic logging and recording after consent. Recordings are transcribed in English and summarized, with action items that become tasks. Transcripts can also be uploaded by hand and are searchable.

## Tech stack

| Layer           | Choice                                                                      |
| --------------- | --------------------------------------------------------------------------- |
| Language        | TypeScript                                                                  |
| Repo            | Monorepo (pnpm workspaces): `core`, one package per module, `web`, `worker` |
| Web app + API   | Next.js (React)                                                             |
| UI              | Tailwind CSS, shadcn/ui, TanStack Table                                     |
| Database        | PostgreSQL (Supabase) with Drizzle ORM                                      |
| Auth            | Supabase Auth, Google and Microsoft sign-in                                 |
| Realtime        | Supabase Realtime                                                           |
| Files           | Supabase Storage                                                            |
| Search          | Postgres full-text search                                                   |
| Background jobs | pg-boss, one queue per module                                               |
| Import / export | ExcelJS, Papa Parse, Google Sheets API (read)                               |
| Phone numbers   | libphonenumber-js                                                           |
| Email           | Gmail API, Microsoft Graph                                                  |
| WhatsApp        | Meta WhatsApp Cloud API                                                     |
| Calling         | Twilio Voice                                                                |
| Transcription   | Speech-to-text API (chosen after a trial on real calls)                     |
| Summaries       | Claude API                                                                  |
| Hosting         | Vercel (web), Railway or Fly.io (worker), Supabase (database, storage)      |
| Quality         | Vitest, Playwright, Sentry, GitHub Actions                                  |

## Roadmap

About 26 weeks for one developer (rough estimate). The core is in daily use by week 10 and complete by week 13, before any channel module is built.

| Stage | Focus                                                                   | Milestone                             |
| ----- | ----------------------------------------------------------------------- | ------------------------------------- |
| 0     | Foundations, test harness, module framework                             |                                       |
| 1     | Core records: contacts, accounts, leads, deals, cases, timeline, search |                                       |
| 2     | Import, export, data quality                                            | Founding team uses it daily (week 10) |
| 3     | Team mode and support: assignment, conflicts, permissions, case queues  | Core complete (week 13)               |
| 4     | Email and WhatsApp modules                                              |                                       |
| 5     | Calling, transcription and summary modules                              |                                       |
| 6     | Web forms, API, reports, hardening                                      | Launch (week 26)                      |
| Later | WhatsApp number per rep, more channels                                  |                                       |

## Getting started

Phase 1 runs entirely on your laptop. You need Node.js 26 LTS, pnpm, Git, Docker Desktop and the Supabase CLI (on Windows, use WSL2).

```bash
git clone <repo-url>
cd leadline
pnpm install
cp .env.example .env.local   # fill in local values
pnpm db:start                # local Postgres, auth, realtime and storage (Docker)
pnpm db:reset                # migrate and load sample data
pnpm dev                     # http://localhost:3000
pnpm check                   # lint, types, unit and integration tests
pnpm demo                    # demo build that peers on your network can open
```

Seeded sign-ins are listed in `docs/runbooks/demo.md` once Stage 1 is built. The build order is in `docs/PLAN.md`; rules for Claude Code are in `CLAUDE.md`.

## Privacy

Leadline holds personal data and call recordings. It stores consent per contact and channel and checks it before any message or call. It also supports role- and field-level access, a full audit log, recording retention rules, regular backups, and export or deletion of a person's data on request.
