# Leadline — Build Plan

Nov 3, 2026 · Taha

> This is the maintained copy of the build plan. The original Word file is in [original/](original/). The ordered task list is in [tasks.md](tasks.md).

## Overview

We're building Leadline, a lead CRM that turns a spreadsheet of leads into a clean shared workspace where a sales team calls, emails and takes notes, with every action written back to the original sheet.

- **In:** Google Sheets, Excel (.xlsx) and CSV files.
- **Work:** a clean lead list, a lead page with full history, one-click call and email, notes, follow-ups.
- **Out:** status, last contact, next follow-up and latest note synced back to the source sheet.
- **Team:** many reps working at once without colliding on the same lead, field or callback slot.

## Key decision: the sheet is the input, not the database

The CRM keeps its own database as the single source of truth and syncs with the sheet. It never uses the sheet itself as live storage.

**Why:** a spreadsheet has no row locking, no stable row IDs, no edit history and tight API rate limits. With several reps clicking at once, writing straight to the sheet loses updates, and anyone who sorts or deletes rows in the sheet would point the CRM at the wrong lead.

| Source                                      | How it connects                   | Write-back                                                             |
| ------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- |
| Google Sheets                               | Live link through the Sheets API  | Automatic two-way sync, batched                                        |
| Excel on OneDrive for Business / SharePoint | Live link through Microsoft Graph | Automatic two-way sync, batched                                        |
| Excel or CSV file on someone's computer     | Upload                            | Download an updated copy on demand (a local file can't be synced live) |

Two additions to the original scope:

- **CSV support.** It's what almost every lead source exports (ad platforms, other CRMs, scraping tools).
- **Direct lead capture, later.** A web form or webhook so new leads land in the CRM without passing through a sheet first.

## Tech stack

TypeScript end to end on Next.js and PostgreSQL: one language and one codebase for the UI, the API and the sync jobs, with a database that can enforce the multi-user rules itself.

| Layer             | Choice                                                  | Why                                                                                     |
| ----------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Language          | TypeScript                                              | One language across UI, API and background jobs                                         |
| Web app + API     | Next.js (React)                                         | UI and server routes in one project, simple deploys                                     |
| UI                | Tailwind CSS + shadcn/ui                                | Clean, consistent components without a design team                                      |
| Lead grid         | TanStack Table (virtualized)                            | Smooth with 10,000+ rows, sort/filter/column picking                                    |
| Database          | PostgreSQL (hosted on Supabase)                         | Row locks, constraints that block double-booking, JSONB for each sheet's custom columns |
| ORM               | Drizzle                                                 | Typed queries, plain SQL migrations                                                     |
| Auth              | Supabase Auth (Google + Microsoft sign-in)              | Reps log in with the accounts they already have                                         |
| Realtime          | Supabase Realtime                                       | Live updates and presence ("Ali is on this lead")                                       |
| Background jobs   | pg-boss worker                                          | Queue lives in Postgres, no Redis; runs imports, sheet sync, reminders                  |
| File parsing      | ExcelJS (.xlsx), Papa Parse (CSV)                       | Read and write Excel, stream large CSVs                                                 |
| Google            | googleapis (Sheets v4 + Drive change notifications)     | Read, write and watch linked sheets                                                     |
| Microsoft         | Microsoft Graph (Excel workbook API, Outlook mail)      | Live Excel sync and sending email from Outlook                                          |
| Phone numbers     | libphonenumber-js                                       | Normalizes numbers for dedupe and click-to-call                                         |
| Calling (stage 5) | Twilio Voice                                            | Browser click-to-call, call logging, optional recording                                 |
| Email (stage 5)   | Gmail API / Graph send-as-user; Resend for system mail  | Emails go from the rep's own inbox and get logged                                       |
| Hosting           | Vercel (web), Railway or Fly.io (worker), Supabase (DB) | Managed, cheap to start, swappable later                                                |
| Quality           | Vitest, Playwright, Sentry, GitHub Actions              | Tests, end-to-end checks, error tracking, CI                                            |

If the team is stronger in Python, FastAPI with the same Postgres design works; it just means two languages and two codebases.

## Architecture & data model

Browsers talk only to the app; the app talks only to Postgres; a separate worker does everything slow or external (imports, sheet sync, email, reminders).

![System architecture: sales reps, app server, PostgreSQL, background worker and four external services](images/architecture.png)

Nothing but the worker calls Google, Microsoft or Twilio, so a slow outside API never blocks a rep's screen.

| Table                         | Holds                                                                        | Notes                                   |
| ----------------------------- | ---------------------------------------------------------------------------- | --------------------------------------- |
| `workspaces`                  | A company or team                                                            | Every other row carries `workspace_id`  |
| `users`, `memberships`        | People and their role (admin, manager, rep)                                  |                                         |
| `sources`                     | A connected sheet or uploaded file, its column mapping and sync state        |                                         |
| `leads`                       | Core fields, `custom` JSONB for extra columns, status, `owner_id`, `version` | `version` powers conflict checks        |
| `lead_source_links`           | Which sheet row a lead came from: `crm_id`, row hash, last synced            | How write-back finds the right row      |
| `activities`                  | Append-only log: call, email, status change, note, import                    | Never edited, so never conflicts        |
| `notes`                       | Free-text notes per lead, with author                                        |                                         |
| `tasks`                       | Follow-ups and callbacks: assignee, due time, lead's timezone                | DB constraint blocks double-booking     |
| `sync_jobs`, `sync_conflicts` | Outbound write queue; values that clashed during sync                        | Conflicts shown to a manager for review |

## Multi-user & conflict handling

Conflicts are prevented by design where possible and caught by the database where not; no rule relies on the UI alone.

- **Field-level saves.** An edit sends only the fields that changed, so two reps editing different fields of one lead both succeed.
- **Versioned records.** If two people change the same field, the second save is rejected with who changed it and to what, and the rep chooses to keep theirs or take the new value.
- **Append-only history.** Calls, emails and notes are new rows, never overwrites, so they can't clash.
- **Lead claiming.** The "Next lead" call queue hands out leads with `SELECT … FOR UPDATE SKIP LOCKED`, so two reps never dial the same person. Open leads show who's on them, and a claim expires after a set idle time.
- **Callback scheduling.** A rep can't hold two callbacks in the same slot and a lead can't have two open callbacks; both are Postgres constraints.
- **Sheet sync.** One writer per sheet (jobs serialized per source) with batched writes to stay inside API quotas. If a cell changed in both the sheet and the CRM since the last sync, neither side overwrites the other: that cell's sync pauses and the clash goes to a review queue, where a manager is notified and picks which value to keep.
- **Live screens.** Every change is pushed to open screens, so nobody works from a stale view.

## Details you might have missed

The biggest one: sheets have no stable row IDs, so the CRM adds a hidden `crm_id` column on first sync; without it, sorting the sheet breaks write-back.

- **Column mapping on import.** A short wizard to say which column is name, phone, email, status; unknown columns are kept as custom fields, not dropped.
- **Dedupe and cleanup.** Phones normalized to international format (0300… becomes +92 300…), emails lowercased, duplicates across sheets flagged for merge.
- **Pipeline and call outcomes.** Configurable statuses (New, Contacted, Interested, Not interested, Won, Lost) and call outcomes (No answer, Busy, Wrong number, Callback requested).
- **Roles and assignment.** Admin, manager, rep; reps see their own leads; round-robin or manual assignment.
- **Timezones.** Callbacks are stored in the lead's timezone and shown in the rep's.
- **Google verification.** Sheets access is a sensitive scope, so a public app needs Google's OAuth verification, which can take weeks. Early workaround: users share the sheet with the app's service-account email.
- **API quotas.** Google and Microsoft cap requests per minute, so writes are batched and retried.
- **Compliance.** Do-not-call and unsubscribe flags, consent notes, access limits on personal data, backups, and export/delete on request.
- **Audit trail and undo.** Every change records who, what and when, and can be reverted.
- **Reminders.** Notifications when a callback is due or overdue.
- **Mobile-friendly.** Reps often call from their phones, so the lead page must work on a small screen.

## Development stages

Seven stages, about 17 weeks for one full-stack developer (rough estimate); a single rep can work leads after Stage 2, and the full promise (team + write-back) is done after Stage 4.

![Build timeline: seven stages over 17 weeks, with MVP at week 6, team beta at week 12 and launch at week 17](images/timeline.png)

Each bar is one stage, run in order; the dashed lines are gates where real users test before the next stage starts.

**Built solo, ready for more.** The code is one TypeScript repo split into modules (import, sync, communication, reporting) with typed boundaries, tests and CI from Stage 0, so a new developer can own a whole module without touching the rest. With a second developer, Stage 5 runs alongside Stage 4 and launch moves up to roughly week 14.

### Stage 0 — Foundations (est. 1 week)

- Repo, CI, environments (dev, staging, prod), error tracking
- Auth with Google and Microsoft sign-in, workspaces, roles
- Core schema with version columns and the append-only activity log from day one

**Done when:** a user can sign in, create a workspace and invite a teammate on staging.

### Stage 1 — Import & view (est. 3 weeks)

- Upload .xlsx and CSV; connect a Google Sheet (read-only for now)
- Column-mapping wizard, phone/email cleanup, duplicate detection
- Lead list: search, filter, sort, saved views, choose columns
- Lead page: all fields, custom fields, source info

**Done when:** a 5,000-row sheet imports cleanly and the list stays fast.

### Stage 2 — Actions & notes (est. 2 weeks)

- Click-to-call (`tel:`) and click-to-email (`mailto:`) with a quick outcome form
- Status changes, notes, activity timeline per lead
- Follow-ups and callbacks with a "Due today" view

**Done when:** a rep can work a full day of calls inside the CRM. **Gate:** MVP usable by one rep.

### Stage 3 — Team mode (est. 3 weeks)

- Lead assignment (manual + round-robin) and the "Next lead" call queue
- Live updates and presence, lead claiming
- Field-level saves, version conflict prompts, double-booking constraints
- Audit log and undo

**Done when:** a scripted test of 10 simultaneous reps shows no lost edits and no lead handed out twice.

### Stage 4 — Write-back sync (est. 3 weeks)

- Google Sheets two-way sync: hidden `crm_id` column, batched outbound writes, change notifications inbound
- Excel on OneDrive/SharePoint via Microsoft Graph; "Download updated file" for uploaded Excel/CSV
- Choose which CRM fields write back to which columns; manager review queue for sync conflicts

**Done when:** actions appear in the linked sheet automatically and survive users sorting or editing the sheet. **Gate:** team beta.

### Stage 5 — Communication (est. 3 weeks)

- Send email from the rep's Gmail/Outlook with templates; replies logged to the lead
- Twilio browser calling with automatic call logging (recording optional, with consent)
- Callback reminders by in-app and email notification

**Done when:** calls and emails log themselves with no manual entry.

### Stage 6 — Reporting & launch (est. 2 weeks)

- Dashboards: calls per rep per day, leads by status, conversion by source
- Backups, rate limiting, security review, Google OAuth verification submitted
- Onboarding flow and help docs

**Done when:** the first outside team runs on it for a week without support tickets that block work.

## Open questions

- [ ] Is this for one company, or a product sold to many companies (multi-tenant SaaS)?
- [ ] How many reps and how many leads at peak?
- [ ] Do reps call from their mobile phones, desk phones or a VoIP dialer?
- [ ] Which CRM fields should be written back to the sheet, and into which columns?
- [ ] Is your Excel mostly on OneDrive/SharePoint, or desktop files?
- [ ] Name: Leadline (working name; check the domain and trademark before launch)
