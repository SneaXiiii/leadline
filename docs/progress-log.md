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

_Last updated: Dec 8, 2026._

**Stage 0: done**, gate passed (CI green on PR #1, which is open for review).

**Stage 1: done**, gate passed: CI green on PR #2 (stacked on PR #1). `pnpm check` is green
(45 unit, 41 integration tests); `pnpm test:e2e` is green against both the dev server and the
production build (29 tests, desktop and 360 px, axe on every screen). The gate's checks are
`rls-coverage.int.test.ts` and `seed-roles.spec.ts`.

**Waiting on the owner:**

- **Stage 4 milestone (deferred):** decide whether the founding team can use Leadline daily on
  one machine (e.g. a 15-minute pretend day as `sara@northwind.test`). The real-sheet gate item
  passed on a dry run of the owner's `Harrow_Leads.xlsx` (32 rows, no duplicates on re-import).
- **4.3 manual check:** import a real Google Sheet shared as "Anyone with the link" (once the
  import screen from 4.5 is in), and one that isn't shared, to see the message.

- **Review and merge** PR #1 (Stage 0), then PR #2 (Stage 1), then PR #3 (Stage 2).
- **WSL2:** the plan says to run inside WSL2 on Windows. This machine has no Linux distro, and
  everything (Docker, Supabase CLI, tests) runs natively on Windows without problems so far.

**Stage 2: done**, gate passed (CI green). PRs #1, #2 and #3 were merged into `main` on
Dec 4, 2026 at the owner's request (merge commits, in order). Note: the GitHub repo's default
branch is still the old `feat/stage-0-foundations`; the owner may want it switched to `main`.

**Stage 3: done**, gate passed, on branch `feat/phase1-stage-3` (from `main`). **3.1 to 3.8 done**, draft PR #4 (base `main`). 3.1: migrations 0007 and 0008,
`tenancy/timeline-schema.int.test.ts`, runbook `docs/runbooks/timeline-partitions.md`. 3.2:
`packages/core/src/timeline/log-activity.ts` (`logActivity`, `linksFor`, `writeOutboxEvent`; an
entry logged on a deal or case is also filed under its contact and company, on a contact under
their company; notes don't move last-contacted; last-contacted never moves backwards; future
times are refused), `providers/clock.ts` (`systemClock`, `FakeClock`), permission
`activities.log` (everyone), schema `schemas/timeline.ts`. 3.3: `timeline/timeline.ts`
(`listTimeline`, keyset paging, author, attachments, transcript), tRPC `timeline.list` /
`timeline.log`, `components/timeline/` (Timeline section on every detail page, "Log activity"
dialog with fields per type), "Last contacted" in contact, company and lead details,
`e2e/timeline.spec.ts`. 3.4: `timeline/file-type.ts` (allowlist by
magic bytes: PDF, PNG, JPEG, GIF, WebP, Word/Excel/PowerPoint, MP3, WAV, Ogg, M4A, UTF-8 text;
the name's extension must match the content), `timeline/attachments.ts` (`addAttachment`: row
and upload in one transaction, upload failure rolls back the row; `attachmentUrl`: 5-minute
signed link), `providers/file-store.ts` (`FileStore`, `MemoryFileStore`), web
`lib/file-store.ts` (Supabase Storage, bucket `attachments`, always served as a download),
routes `POST /api/attachments` and `GET /api/attachments/[id]` (`lib/api-member.ts` checks
sign-in, workspace, permission and Origin), "Attach file" on every timeline entry.
3.5: `timeline/transcript-text.ts` (.vtt and .srt
cues to one line each, voice tags kept as "Name: …", timings/numbers/markup removed; .docx read
with a small zip reader on `node:zlib`, one line per paragraph; .txt tidied), `timeline/
transcripts.ts` (`addTranscript`: calls only, one per call, content must match the extension,
outbox event `transcript.added`; `getTranscript`), route `POST /api/transcripts`, tRPC
`timeline.transcript`, "Add transcript" on calls and a folded "Transcript" view that loads on
open. Test helpers `makeZip` / `makeDocx` in `@leadline/testing`.
3.6: `tasks/zoned-time.ts` (wall time in an IANA
zone to an instant and back with Intl; daylight-saving gaps move forward, overlaps take the
earlier instant; `dayBounds`), `tasks/tasks.ts` (`createTask`, `completeTask`, `cancelTask`,
`reopenTask`, `rescheduleTask`, `listTasks` today/overdue/upcoming mine or everyone's,
`listRecordTasks`; times are read in the contact's timezone when there is a contact, else the
workspace's; a callback is overdue once its slot has ended; past times refused), exclusion
violations (`23P01`) map to `ConflictError`, permission `tasks.manage` (everyone), contact
`timezone` field, `Member.workspaceTimezone`, tRPC `tasks.*`, Tasks section on every detail page,
`/tasks` page (Due today / Overdue / Upcoming, mine or everyone's), "Tasks" nav link.
`pnpm check` green (197 unit, 137 integration); E2E 74 passed.
3.7: migration `0009_stage_3_search_indexes.sql` (trigram GIN indexes on contact/company/lead
names and contact email), `search/search.ts` (`searchEverything`: names by substring or near-miss
via `extensions.similarity` / `%`, contacts also by email; timeline and transcripts by
`websearch_to_tsquery('simple')` with `ts_headline` snippets; each text hit linked to the record
it's filed under; archived records and entries filed under them are left out), schema
`schemas/search.ts` (`searchQuery`, `MATCH_START`/`MATCH_END` snippet markers), tRPC
`search.all`, a search box in the header (`next/form`, works before JS loads) and a `/search`
page grouped into Contacts, Companies, Leads, Timeline and Call transcripts with highlighted
matches, `e2e/search.spec.ts`. `pnpm check` green (198 unit, 144 integration); E2E 78 passed.
3.8: table `record_views` (migrations 0010 and 0011: one row per person and record, personal
RLS like saved views), `home/recent.ts` (`noteRecordView` upsert, `listRecentlyViewed` skipping
archived records), `home/dashboard.ts` (`getDashboard`: my tasks today, my overdue callbacks,
recently viewed), optional `kind` filter on `taskList`, tRPC `home.dashboard` / `home.viewed`,
`DetailPage` takes the record `id` and notes the visit (`components/home/note-view.tsx`),
dashboard panel on `/`. The seed now adds 5 open tasks per seeded person timed around the seed
run (`seed/tasks.ts`: two in the next few hours, two missed callbacks, one next week) and runs
`ANALYZE` after loading. "Overdue" and similar badges are outlined instead of tinted (the tint
failed axe colour contrast). `pnpm check` green (200 unit, 149 integration); E2E 84 passed
against the production build.
**Stage 3 gate passed** (Dec 5, 2026): `e2e/stage-3-gate.spec.ts`, as a member in a fresh
workspace (rerunnable, leaves the seed alone, like the Stage 2 gate): 5 contacts, 10 calls with
outcomes, a note each, 3 callbacks, a transcript, the contact found by a word only in the
transcript, and the dashboard's Recently viewed. `pnpm check` green (200 unit, 149
integration); E2E 86 passed against the production build. The owner may still want to run the
day by hand as a seeded user (e.g. `sara@northwind.test`).

**Stage 6: in progress** on `feat/phase1-stage-6` (stacked on `feat/phase1-stage-5`). all tasks
done (6.1 to 6.6); demo-script gate item passed. **The Phase 1 milestone waits on the owner's
manual checks** (below). **Waiting on the owner before "Phase 1 complete":** (1) 6.3: someone
off the network opens a Cloudflare quick tunnel link (steps in `docs/runbooks/demo.md`); (2) 6.6:
a peer follows the README on their own laptop; (3) the Stage 5 check with 4 people on 4 devices
for 30 minutes (`pnpm demo` now serves the LAN); (4) the Stage 4 milestone (daily use on one
machine). **Product question:** a call logged on a lead stays on the lead's timeline after
conversion; the new contact links to the lead under "Came from leads" but doesn't show the call
on its own timeline.
Details under the "Stage 6 starts" log entry.

**Stage 5: all tasks done (5.1 to 5.8); simulator gate passed.** Draft PR #6. The 4-devices
gate item waits for 6.2 (owner: do it after Stage 6 is built).

**Stage 4: all tasks done (4.1 to 4.9); gate waiting on the owner** (real sheets, above). CI
green on PR #5, ready for review. On branch `feat/phase1-stage-4` (stacked on `feat/phase1-stage-3`,
PR #4). **4.1 done:** `packages/testing/fixtures/` (`clean-leads.csv` 200 rows,
`messy-leads.csv` and `messy-leads.xlsx` 120 rows each with 10 deliberate duplicates,
`leads-50k.csv`, `multi-tab.xlsx` with Leads 80 / Contacts 60), described in
`fixtures/README.md`, generated by `pnpm --filter @leadline/testing fixtures`
(`scripts/make-fixtures.ts`, fixed seeds; phones unique by construction), `fixturePath` /
`readFixture` in `@leadline/testing`. Added `exceljs` 4.4.0 and `@faker-js/faker` as dev
dependencies of `@leadline/testing` (both in the pinned stack).
**4.2 done:** `packages/core/src/import/parse.ts`: `parseSheet` (by content: zip → .xlsx,
else CSV), `parseCsv` (Papa Parse step-by-step, delimiter detected, UTF-8 with Windows-1252
fallback), `parseXlsx` / `listTabs` (ExcelJS; header row found within the first 20 rows; a
two-row header merged across columns becomes "Name First"; cells trimmed, dates ISO, formulas
give their result; blank rows dropped; unnamed and repeated headers named; an .xlsx unpacking
to over 200 MB is refused). Zip reading moved to `files/zip.ts` (shared with .docx
transcripts). `exceljs` and `papaparse` added to `@leadline/core`. Fixed a flaky 2.9 test (audit
rows read without ORDER BY).
**4.3 done (automated part):** `import/google-sheets.ts` (`parseSheetLink`: ordinary,
`/u/N/` and published links, tab from `gid`; `sheetCsvUrl`; `fetchGoogleSheet`: only the export
address built from the id is fetched, never the pasted link; clear messages for not shared by
link, missing, too big, no answer). `providers/http.ts`: `HttpClient`, `fetchHttpClient`
(redirects followed by hand, at most 3, every hop https on an allowed host with no port or
login; 20 MB and 20 s caps), `ReplayHttpClient` (same redirect handling over recorded
responses). Responses in `packages/testing/fixtures/google-sheets-responses.json` are
**hand-written** to match Google's behaviour, not captured live. **Manual check with a real
shared sheet is waiting on the owner** (possible once the import screen exists, 4.5).
**4.4 done:** migrations `0012_stage_4_imports.sql` (tables `imports`, `import_rows`; status
uploaded → ready → queued → running → done | failed, then undoing → undone) and
`0013_stage_4_imports_rls.sql` (everyone in the workspace reads; admins and managers insert and
update; nobody deletes; private `imports` bucket, 20 MB). `import/imports.ts`: `sheetFileType`
(by content, not name: empty, over 20 MB, .xls, wrong extension and disguised files refused with
a reason), `uploadImport`, `importGoogleSheet`, `getImport`; the first tab with rows is chosen for
a workbook; row and stored file in one transaction. `FileStore.get`; web `supabaseFileStore`
takes a bucket. Route `POST /api/imports` (multipart `file`; 413 before reading an oversized
body), tRPC `imports.fromGoogleSheet` / `imports.get`, permission `imports.manage` (admins,
managers). Tests: `import/imports.int.test.ts`, `e2e/imports-api.spec.ts`, permission test.
**4.5 done:** migrations `0014_stage_4_import_mappings.sql` (table `import_mappings`, one per
workspace and set of tidied headers; `imports.sample` keeps the first 3 rows for examples) and
`0015_stage_4_import_mappings_rls.sql` (read by everyone in the workspace, written by admins and
managers, never deleted). `import/columns.ts` (pure): the fields each target offers (lead: full
name, first, last, company, job title, email, phone, source; contact: the same names, email,
phone, job title, company linked by name, timezone; plus custom fields as `custom.<key>`),
`guessMapping` (exact names first, then phrases inside a header like "Contact Email"; each field
once; full name dropped when first/last name are found), `checkMapping` (unknown columns or
fields, a field twice, full name with first/last, no name column). `import/mapping.ts`:
`importMappingSuggestion` (this import's mapping, else the saved one for the same headers, else a
guess) and `saveImportMapping` (also upserts the saved mapping); `chooseImportTab` in
`imports.ts` re-reads the stored workbook. Only imports that haven't run can change
(`ConflictError`). tRPC `imports.chooseTab` / `suggestMapping` / `saveMapping`. Pages
`/imports/new` (upload or Google Sheet link) and `/imports/[id]` (tab, leads or contacts, one
select per column with examples); "Import" button on Leads and Contacts for admins and managers;
members see a message instead. Saving the mapping leaves the import at `uploaded`: the check in
4.6/4.7 moves it on. Tests: `columns.test.ts`, `mapping.int.test.ts`, `e2e/imports.spec.ts`.
**4.6 done:** migrations `0016_stage_4_import_row_notes.sql` (`import_rows.note`: why a row is
skipped, or what an update changes) and `0017_stage_4_import_rows_recheck.sql` (admins and
managers may delete the rows of an import that hasn't run, so checking again replaces them;
never after it runs). `import/rows.ts` (pure): `prepareRow` (mapping → form-shaped values, full
name split into first and last, checked with `leadImportRow` / `contactImportRow` from the
record schemas and `cleanCustomFields`; blank cells never clear a value; a bad phone or email is
kept as typed and flagged, as in manual entry, not an error), `newRecordProblems` (no name, a
required custom field), `changedKeys` (email compared normalised, phone by E.164, company case
blind). `import/run.ts`: `checkImport` (match by normalised email, then E.164 phone, oldest
record wins; the same person again in the file → skip "The same person as row N"; converted
lead → skip; nothing new → skip; else update or new; import becomes `ready` with counts) and
`runImport` (1,000 rows per transaction: new rows re-matched in case someone added the person
since the check, then inserted in bulk with audit rows; updates locked, saved with
`saveChanges`, old column values kept in `previous_values` for undo; a contact's company found
by name in any case or created; `done`, or `failed` and rethrown). No route or screen yet: the
review screen (4.7) and the job (4.8) call these. Decided: a matched row with nothing new is a
**skip**, not an update; the fixture README's 50k note now says so.
**4.7 done:** `import/review.ts` (`listImportRows`: keyset pages by row number, optionally one
kind), the import summary now carries `counts`, `processedRows` and `failure`; tRPC
`imports.check`, `imports.rows` (infinite) and `imports.run` (synchronous for now; 4.8 moves it
to pg-boss). The mapping step's button is now "Save and check rows": it saves, checks and opens
`/imports/[id]/review`: counts as filter buttons (All, New, Updates, Skipped, Errors), a table of
rows (row, result, name, email, phone, the note or the errors) in a keyboard-scrollable region,
"Import N rows" (new + updates; says how many rows with errors are left out), "Back to columns",
and the outcome once it has run. A mapping page for an import that already ran links to its
review instead. Tests: `review.int.test.ts`, `e2e/import-review.spec.ts` (with errors: 0 leads
until confirmed, then 3), permission tests for the new procedures.
**4.8 done:** `pg-boss` 12.41.0 added to `@leadline/db` (in the pinned stack; only db talks to
Postgres, and `pg-boss` is now in dependency-cruiser's driver rule). `@leadline/db/jobs`
(`startJobs`: creates queues if missing, one attempt per job, 1 h expiry). Core
`providers/jobs.ts` (`JobQueue`, `MemoryJobQueue`, `IMPORT_JOB`, `importJobData` Zod schema),
`queueImport` (ready → queued, job sent after the commit; back to ready if sending fails) and
`runQueuedImport` (runs as the person who confirmed; fails with a reason if they can no longer
import). Web `lib/jobs.ts` + `instrumentation.ts` start pg-boss and the worker once per server
process (skipped during `next build`); `serverExternalPackages: ["pg-boss"]`. `imports.run`
now queues; the review screen polls every second while queued/running/undoing and shows a
progress bar ("Importing: X of Y rows"). Undo (`import/undo.ts`, `imports.undo`, migration
`0018_stage_4_import_applied_values.sql`): archives the records the import added (audit
"<type>.archived", reason "import undone") and puts back each updated column only while it still
holds what the import set (`applied_values`), so later edits are kept; done or failed imports,
once. **50,000 rows import in about 37 s** (upload → check → run) with
`pnpm test:speed` (new script and Vitest project `speed`, `*.speed.test.ts`). Kept out of
`pnpm check` on purpose: it rolls back ~150k rows, and the dead rows made the first-run setup
tests (which delete every workspace) time out. Known limit: if the server stops mid-import the
import stays `running`; nothing resumes it yet. Tests: `undo.int.test.ts`,
`import.speed.test.ts`, `e2e/import-review.spec.ts` (job + undo).
**4.9 done:** export: `export/export.ts` (`exportList`: pages through `listRecords`, so search,
filters and sort match the screen; up to 100,000 rows; a person's name is two columns, First
name and Last name; headers are the ones the importer recognises; custom fields as `cf.<key>`),
CSV with a BOM and CRLF, every cell starting with = + - @ tab or CR prefixed with `'`
(`neutralizeCell`; the importer strips that `'` again), .xlsx written with ExcelJS as text cells
only (never formulas). `POST /api/exports` (Origin checked) and an "Export" dialog in every list
(format, columns; the visible ones to start with). New permissions `records.export` and
`records.merge` (admins and managers). Duplicates: `duplicates/duplicates.ts` (`findDuplicates`:
active contacts or unconverted leads sharing a normalised email or E.164 phone, grouped
union-find style; `mergeRecords`: locks both, takes the chosen fields (`take`) from the other,
fills custom values the kept one lacks, moves tasks (and for contacts deals, cases, consents
unless the kept one has that channel, and converted-lead links), archives the other with
`merged_into_id`, audit `<type>.merged`). Timeline entries are append-only, so they stay where
they are: `listTimeline` for a contact or lead also reads entries filed under records merged into
it. Migration `0019_stage_4_merged_records.sql`. `/duplicates?type=contact|lead` with a merge
screen per group (keep, merge into it, a choice per differing field) and "Find duplicates" on
Leads and Contacts. List rows for leads and contacts now carry `firstName` / `lastName`. Tests:
`export.int.test.ts` (export then re-import: 200 rows, all skipped, as .csv and .xlsx; `=` cells
neutralised), `duplicates.int.test.ts`, `e2e/export-duplicates.spec.ts`, permission tests.
`pnpm check` green (251 unit, 182 integration); E2E 104 passed on the dev server and the
production build.
Known limit: search leaves out timeline entries filed under a merged (archived) record.

Stage 4 plan as posted (Dec 5, 2026):

- 4.1 fixtures, generated by a deterministic script and committed, with a README.
- 4.2 parsers in `packages/core/src/import/`: ExcelJS for .xlsx (choose a tab, detect the
  header row, flatten merged cells), Papa Parse streaming for CSV; one row shape for both.
- 4.3 Google Sheets share link → CSV export URL, fetched through a provider interface (tests use
  a recorded response); a clear error when the sheet isn't shared by link.
- 4.4 `POST /api/imports` with size and type limits checked by content; private `imports`
  bucket; `imports` and `import_rows` tables with RLS.
- 4.5 mapping wizard (lead or contact, guessed columns, custom fields); `import_mappings`
  saved per set of headers.
- 4.6 matching by E.164 phone and normalised email: new, update or skip.
- 4.7 review screen with counts and a row preview; nothing saved until confirmed.
- 4.8 pg-boss job in the app's Node process with progress; previous values kept per row for
  undo.
- 4.9 duplicate finder and merge (keeps both timelines); export any list to .xlsx or .csv with
  formula cells neutralised.
- Waiting on the owner later: the manual 4.3 check with a real shared sheet, and the gate's
  real lead sheets.

**Gotcha (3.8):** `lists.spec.ts` "respond in under a second" can fail when the whole E2E
suite runs against `pnpm dev` (the list request goes from ~110 ms to 300–700 ms under parallel
load). It passes alone and in the full suite against the production build (`CI=1 pnpm
test:e2e`), which is what CI runs. After `pnpm db:reset` without fresh statistics it was also
slow; the seed now runs `ANALYZE`.

Note: uploads from E2E runs stay in the local bucket after their workspaces are deleted (the
database rows go, the objects don't). Harmless locally; `pnpm db:reset` clears storage too.

**Gotchas from 3.3:** after a schema change, restart `pnpm dev` (the running dev server kept a
stale Drizzle schema and failed every insert with "Cannot read properties of undefined (reading
'replace')"). `expectNoA11yViolations` now retries for up to 8 s, because `router.refresh()` can
remove `<title>` for a moment while axe runs.

Plan as posted (Dec 4, 2026):

- 3.1 `interactions` partitioned by month (partitions in schema `interaction_partitions`, Jan
  2024 to Dec 2029 plus a default; `app.create_interaction_partitions`), append-only (grants plus
  a trigger; workspace deletes still cascade), `attachments`, `transcripts`, `tasks` (callback
  slots can't overlap per contact: btree_gist exclusion constraint), `outbox_events` (write-only
  for people), last-contacted columns on contacts, companies and leads, `timezone` on contacts and
  workspaces, private `attachments` bucket.
- 3.2 `logActivity`: interaction + last-contacted + outbox event in one transaction.
- 3.3 log call, email, WhatsApp, meeting, note on every record type; timeline on detail pages.
- 3.4 attachments sniffed by content (allowlist), size-limited, signed URLs.
- 3.5 transcripts (.txt, .vtt, .srt cleaned; .docx read with a small built-in unzip on
  `node:zlib`, no new dependency; the owner can ask for `mammoth` instead).
- 3.6 tasks and callbacks with an injectable clock; Due today / Overdue in the right timezone.
- 3.7 search across contacts, companies, notes and transcripts (full-text + pg_trgm).
- 3.8 home dashboard: my tasks today, overdue callbacks, recently viewed (`record_views`).

**2.10, pipelines and case settings (done):**

- Core `packages/core/src/settings/workflow.ts`: `getWorkflowSettings` (anyone) and, for admins
  (new permission `settings.manage`; RLS already limited writes to admins): add, update (name,
  kind, probability), move up/down, archive for stages, case statuses and priorities; create,
  rename, archive pipelines (a new pipeline starts with New, Won, Lost). All audited.
- Records point at stages, statuses and priorities by id, so a rename shows everywhere at once.
  Removing is archiving, refused while active records use it ("1 deal is still in …"), and a
  pipeline keeps an open stage, cases keep an open status and a priority, the workspace keeps a
  pipeline. Archived ones drop out of form and filter choices but old records still show them.
- tRPC `settings.*`. UI: `/settings` (admins get a "Settings" nav link, which replaced "Custom
  fields") linking to `/settings/workflow` ("Pipelines and cases") and `/settings/fields`.
- Tests: `settings/workflow.int.test.ts` (acceptance: renaming a stage keeps existing records
  readable, under the new name), permission test, `e2e/workflow-settings.spec.ts`.
- **Gotcha:** pressing Alt+N right after `page.goto` can beat hydration; wait for something the
  client renders (e.g. the list count) first.

**2.9, lifecycle stages and lead conversion (done):**

- Lifecycle stages on contacts were already in place (enum, form field, list filter, audit). A
  converted lead moves a linked contact from "lead" to "prospect"; new contacts from conversion
  start as "prospect".
- Core `packages/core/src/records/convert.ts`: `previewLeadConversion` (the contact matching the
  lead's email, else its phone; the company matching its company name) and `convertLead` (one
  transaction as the user: link or create the contact, match or create the company, optional
  deal in the first stage, mark the lead converted with links, audit `lead.converted`). Options:
  `contactId` to pick a contact, `newContact` to force a new one, `accountId` to pick a company.
  A lead with only a company name can't be converted (a contact needs a name). Required custom
  fields on contacts, companies or deals block conversion (the message names the field).
- tRPC `records.convertPreview` (`records.read`) and `records.convertLead` (`records.update`; the
  service also checks `records.create`).
- UI: "Convert lead" dialog on the lead page (shows the match and lets you create a new contact
  anyway, says which company it links or creates, optional deal), then opens the contact.
- Tests: `records/convert.int.test.ts` (acceptance: a lead whose email exists links to that
  contact, no duplicate), permission test, `e2e/convert-lead.spec.ts`.

**2.8, custom fields (done):**

- Shared rules in `packages/core/src/schemas/custom-fields.ts` (browser-safe): definition
  schemas, `fieldKeyFromLabel`, and `cleanCustomFields(defs, input, existing, creating)`, which
  both the services and the forms use. Types: text, number, date, picklist, yes/no. Blank clears a
  value; unknown keys, wrong types, choices outside a picklist, and blank required fields are
  refused (a single problem comes back as the error message, e.g. "Choose one of: …").
- Core `packages/core/src/custom-fields/definitions.ts`: list (anyone), create/update/archive
  (new permission `fields.manage`, admins only; RLS already limited writes to admins). Keys come
  from the label, never change, and are never reused (archived fields keep theirs; a new "Tier"
  after an archived one is `tier_2`). Archiving keeps stored values. Every change is audited.
- All five record services check `customFields` on create and update (`checkCustomFields`);
  updates merge into the stored values.
- Lists: rows carry `customFields`; picklist and yes/no fields are filters keyed `cf.<key>`;
  every custom field is an optional column `cf.<key>` (off by default).
- Forms: custom fields render after the standard ones as `cf__<key>` (a dot would nest in React
  Hook Form); `RecordForm` now loads field definitions and setting choices before it starts.
- Detail pages list custom values under Details. Admin page `/settings/fields` ("Custom fields"
  in the nav for admins): add, rename, change choices, make required, remove. Members get a
  read-only view.
- Tests: `custom-fields/definitions.int.test.ts` (the acceptance check: an invalid picklist value
  is refused), list filter test, permission tests, unit tests, `e2e/custom-fields.spec.ts`.

**2.7, quick-add (done):**

- New dependency `@radix-ui/react-dialog` 1.3.1 in `packages/ui` (the dialog shadcn/ui is built
  on; Radix is in the pinned stack). `packages/ui` gained `dialog.tsx` and `textarea.tsx`.
- Core `createRecord` / `updateRecord` (`packages/core/src/records/write.ts`) route
  `{ type, data }` to each type's service and return `{ type, id, name, version, accountId }`.
  tRPC `records.create` (`records.create` permission) and `records.update` (`records.update`).
- `apps/web/src/components/record-form/`: `fields.ts` describes each type's form (shared by
  create and edit; values are strings, `toPayload` converts, the services' own create schemas
  validate in the browser); `record-form.tsx` (React Hook Form); `record-picker.tsx` (combobox
  that searches `records.list`); `quick-add.tsx` (provider in the app layout, "New" button in the
  header, Alt+N, starts on the page's record type, offers "Add a deal/case for X" after a save);
  `edit-record.tsx` ("Edit" on every detail page; converted leads aren't editable).
- Detail pages have "Add a deal / case / contact" buttons that prefill the links.
- Updates send only the fields that changed (compared with the starting values; RHF's
  `dirtyFields` is empty unless read during render, which bit once).
- The E2E `account` fixture now gives its workspace the default pipeline and case settings.
- `expectNoA11yViolations` now waits for a `<title>` first (Next streams it after client
  navigation and `router.refresh()`; axe flagged `document-title` intermittently).
- `e2e/quick-add.spec.ts`: Alt+N on /cases -> contact -> "Add a case for Zara Ahmed" -> case,
  URL unchanged, list shows it; New button -> company -> contact picking the company by typing ->
  edit the contact -> add a deal from its page.

**2.6, detail pages (done):**

- Core `getRecordDetail` (`packages/core/src/records/detail.ts`): one record plus its links. A
  contact: company, deals, cases, leads converted into it. A company: contacts, deals, cases. A
  deal: pipeline, stage, company, contact. A case: status, priority, company, contact. A lead:
  the contact, company and deal it became. Archived records are left out; related lists show
  the latest 50 with the total.
- Pages `/contacts/[id]`, `/companies/[id]`, `/leads/[id]`, `/deals/[id]`, `/cases/[id]` are
  server components that call the service through `components/record-detail/load.ts` (missing,
  archived, other-workspace and malformed ids are all a 404). Shared parts in
  `components/record-detail/parts.tsx`; formatters moved to `lib/format.ts`, paths to
  `lib/record-paths.ts`. Each list's first column now links to the record.
- `e2e/record-detail.spec.ts`: deal -> its contact -> the contact's company (lists the contact)
  -> back -> the contact's deal; every list opens a record; 404s; signed-out redirect; axe.
- **Gotcha:** Next streams `<title>` from `generateMetadata` after a client navigation, so axe
  can run before it exists. Wait with `toHaveTitle(...)` before `expectNoA11yViolations`.

**2.5, saved views (done):**

- Table `saved_views` (migration 0005) with `user_id`, `record_type`, `name`, `query` (the list's
  URL query string); names unique per person and list, ignoring case. RLS (0006): a person sees
  and changes only their own views, in a workspace they belong to. Hard delete is allowed: a view
  is a preference, not a business record. No audit entries for the same reason.
- Permission `views.manage` for every role. Core service `packages/core/src/views` (list, save,
  delete); `view` and `cursor` keys are stripped before saving. tRPC `views.list/save/delete`.
- UI: a "Saved views" menu on every list toolbar (`record-list/saved-views.tsx`): open a view,
  save the current list under a name, delete one. `?view=<id>` marks the open view; any change
  to the list drops it, and the menu label goes back from "View: <name>" to "Saved views".
  `Menu`/`Check` moved to `record-list/menu.tsx`. The search box now follows the URL when a view
  opens (it used to only push to the URL).
- `e2e/saved-views.spec.ts`: save, reload, reopen (list, search box and filter come back),
  duplicate name refused, changing the list leaves the view, delete; axe on the open menu.
- The list's "filter under 1 s" check can miss on the dev server's first, cold compile (1.4 s
  once); it passes warm. CI runs the production build, where it's fast.

**2.4, list views (done):**

- The seed loads fictional records with faker (fixed seed, fixed reference date, deterministic
  UUIDv7 ids): 200 companies, 5,000 contacts, 300 leads, 120 deals, 60 cases
  (`packages/db/src/seed/records.ts`). `pnpm db:seed` takes about 2.5 s.
- Core list service `listRecords` / `listFilterOptions` (`packages/core/src/lists`): search,
  filters (OR within a key, AND across keys), sort, keyset cursor paging on (sort value, id), the
  total on the first page. Integration tests pass, including paging that visits every row exactly
  once for every sort in both directions.
- tRPC `records.list` and `records.listOptions`.
- UI: `apps/web/src/components/record-list` (TanStack Table v9 with column visibility, TanStack
  Virtual rows, infinite query, search box, filter and column menus, sortable headers; all state in
  the URL: `?q=…&stage=…&sort=name.asc&cols=…`) and pages /contacts, /companies, /leads, /deals,
  /cases with nav links.
- URL updates use `window.history.replaceState` (Next keeps `useSearchParams` in sync) plus
  `useOptimistic`, so a filter change runs only the list query, not a server re-render of the page.
  With `router.replace` a filter took about 1.4 s in dev; now well under the 1 s budget.
- Filter and column menus are native `<details>` that also close on Escape or an outside click.
- `e2e/lists.spec.ts` (desktop and 360 px): 5,000 contacts listed with only a window of rows in
  the page; a stage filter and a search each respond in under 1 s; the view survives a reload from
  the URL; header sorting with `aria-sort`; the column picker; scrolling loads further pages; every
  record list loads with its seeded count; axe passes.

**Gotcha:** writing files through bash heredocs or inline node scripts sometimes collapses double
backslashes. Write code that contains backslashes with the editor tools, then grep to check.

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
- **Archived rows are hidden by services, not RLS.** RLS on records is about the workspace only;
  every read uses `notArchived()` from `@leadline/db`. Filtering archived rows in an RLS SELECT
  policy makes Postgres refuse the UPDATE that archives a row.
- **Record services** (`packages/core/src/records`): parse with the shared Zod schema, check the
  permission, run as the actor (`asActor`), lock the row before updating, audit only changed
  fields, bump `version` (optional expected-version check), translate database refusals into
  `ValidationError`/`ConflictError`. Update schemas must not carry `.default()`s (Zod 4 keeps
  defaults through `.partial()`, which would blank unsent fields).
- **Archiving** is for admins and managers; members create and update. Easy to change in
  `permissions.ts` if the team wants otherwise.
- **Workspace defaults:** every new workspace gets a Sales pipeline (New, Qualified, Proposal,
  Negotiation, Won, Lost), case statuses (Open, Waiting on customer, Resolved) and priorities (Low,
  Normal, High, Urgent); `default_country` is `PK`.
- **Local Supabase config:** `site_url` is `http://localhost:3000` (cookies are per host), and
  the local rate limits are raised so repeated E2E runs aren't throttled.
- **Package boundaries** are dependency-cruiser rules in `.dependency-cruiser.cjs`, with a unit
  test (`packages/config/src/boundaries.test.ts`) proving each rule still fires.
- **Supabase's own SQL seed is off** (`supabase/config.toml`); seeding is task 1.7.
- **Record history is readable by anyone who can see the record** (task 5.7, migration 0027).
  Before, only admins and managers read the audit log; members couldn't see or undo changes to
  their own records (and a 5.3 clash said "Someone" to them). Workspace entries (members, roles,
  invitations) stay admin/manager-only. To go back: drop policy `audit_log_select_records`.
  **Confirmed by the owner on Dec 7, 2026.**
- **The demo seed's dates follow the day it's loaded** (task 6.1). Records, ids and text are the
  same on every run; every date is moved by whole days (Lahore time) so the newest activity is
  this morning. Otherwise "this week" in reports and "overdue" tasks would drift out of date.
- **No hosting until after Stage 6** (owner, Dec 7, 2026): the demo route is 6.2 (LAN) and 6.3
  (Cloudflare tunnel). Azure was asked about and deferred.

## Log

### Dec 7, 2026 (Stage 6 starts)

- Owner said start Stage 6, keep the 5.7 history decision, and do the 4-device check after.
  Branch `feat/phase1-stage-6` (from `feat/phase1-stage-5`).
- **6.1 done:** `packages/db/src/seed/demo.ts` (`seedDemoRecords`, `demoShift`, `DEMO_COUNTS`):
  Crescent Packaging, a fictional Lahore packaging supplier; 4 people (`ayesha@crescent.test`
  admin, `bilal@` manager, `sara@` and `hamza@` members, password `leadline-demo`); 2,000
  contacts, ~320 companies, 400 leads in every status (~65 converted into contacts, companies and
  deals), ~200 deals in every stage with their stage moves in history, 100 cases, ~5,600
  timeline entries over 90 days (a few this morning), 8 tasks each, a "created" history entry on
  every record. Fixed random seed and fixed ids (settings included); domains are `.test`.
  `pnpm db:reset --demo` loads it (the flag passes through to `seed --demo`); `seed()` and
  `seedDemo()` share one loader. Test: `packages/testing/src/demo-seed.int.test.ts` loads it
  three times in rolled-back savepoints (twice on one day, once three days later) and compares a
  fingerprint of every row with dates moved back.
- **6.2 done:** `pnpm demo` (`apps/web/scripts/demo.ts`): refuses if port 3000 is busy or the
  database isn't local; refuses to reset a database holding anything but seeded or test
  accounts (`src/demo/other-data.ts`: people not on `example.test`, `northwind.test` or
  `crescent.test`, and their workspaces), unless `--wipe`; `--keep-data` serves what's there,
  `--skip-build` reuses the last build. Then `pnpm db:reset --demo`, `pnpm build`, and
  `next start --hostname 0.0.0.0 --port 3000` with `DEMO_LOGIN=true LEADLINE_DEMO=true`, and
  prints the LAN address (`src/demo/lan.ts`: real adapters before WSL/Hyper-V ones; here
  `http://192.168.1.7:3000` on Ethernet).
  **The browser now reaches Supabase through the app**: `next.config.ts` rewrites `/supabase/*`
  to `NEXT_PUBLIC_SUPABASE_URL` (Next proxies the Realtime websocket too), `proxy.ts` skips
  `/supabase/`, and `lib/supabase/browser.ts` uses `<page origin>/supabase` while reading the
  session cookie the server wrote (`lib/supabase/urls.ts`). So a phone on the Wi-Fi or a
  tunnel needs only port 3000, and Supabase's ports never have to be reachable. Same in `pnpm
dev`, so the Realtime E2E tests cover it.
  One-click sign-in (`lib/dev-login-rule.ts`): on in development with `DEMO_LOGIN=true`; in a
  production build only with `LEADLINE_DEMO=true` (set by `pnpm demo`) **and** a database on
  this machine. New env var `LEADLINE_DEMO` in `.env.example`; a unit test now checks
  `.env.example` lists every variable. Removed `scripts/not-yet.mjs`.
  Checked: `pnpm demo` end to end; two browsers at `http://192.168.1.7:3000` signed in with one
  click as Sara and Bilal, Sara saw "Bilal Ahmed is viewing" and his edit live (4 of 5 runs;
  the miss was the first run against a cold server, Realtime's first subscription). The Windows
  firewall already lets Node accept connections on this (Public) network. Real devices on the
  Wi-Fi: the owner's 4-device check.
- **6.3 done (Dec 8):** "Demo data" banner (`components/demo-banner.tsx`, an `aside` labelled
  "Demo data") on every app screen and the sign-in page whenever one-click sign-in is on; never
  in a normal production build. Origin checks now compare the host the browser asked for
  (`X-Forwarded-Host`, else `Host`) without the scheme, as Next does for server actions, because
  a tunnel ends https before the app (`lib/same-origin.ts`: `fromThisSite`, `siteOrigin`; used by
  `api-member.ts` and the tRPC context). `docs/runbooks/demo.md` rewritten: same-room steps,
  firewall and client-isolation help, Cloudflare quick tunnel steps, demo sign-ins. Tests:
  `same-origin.test.ts`, banner E2E in `dev-login.spec.ts`. `pnpm check` green (279 unit, 211
  integration); E2E 118 passed, 3 skipped (production-only). The import specs that failed on
  narrow in the paused run passed. Manual tunnel check waits on the owner.
- **6.4 done (Dec 8):** Skeleton (`packages/ui/src/skeleton.tsx`) and `components/loading-lines.tsx`
  replace the "Loading…" lines in the dashboard, task lists, timeline, history, duplicates,
  workflow settings, record form and import review. Record lists show placeholder rows while
  loading; they used to say "No contacts match" before the first page arrived. An empty list
  with no search says "No contacts yet" with "Add a contact" (quick-add on that type) and, for
  contacts and leads, "Import a sheet"; a search with no hits offers "clear the filters". Other
  empty states now say what to do next. Error pages: `(app)/error.tsx` (Try again, the error's
  digest as a reference), `(app)/not-found.tsx` (inside the app shell, with a search box), root
  `not-found.tsx` and `global-error.tsx`. Keyboard shortcuts (`components/shortcuts/`): `?` or the
  header's "?" button opens the list, `/` focuses the header search (`aria-keyshortcuts`), Alt+N
  is quick-add; ignored while typing. **Decision:** no `(app)/loading.tsx`: a route-level loading
  boundary makes a missing record answer 200 instead of 404 (Next streams the shell first), and
  every page already loads its data behind its own skeleton. `global-error.tsx`/`error.tsx` have
  no E2E (nothing can make a page throw without test-only code). Tests: `e2e/polish.spec.ts`
  (empty lists, clear filters, placeholder rows while a held request loads, 404 inside the app
  and outside, shortcuts; axe on each). `pnpm check` green; E2E 130 passed, 3 skipped.
- **6.5 done (Dec 8):** migration `0028_stage_6_report_views.sql`: `report_leads_by_status`,
  `report_deals_by_stage` (every stage, zero when empty), `report_open_cases_by_status` (open
  kinds only), `report_activity_by_day` (entries per author, type and the workspace's local
  day). All `security_invoker`, so each reader's row-level security applies (a member's report
  counts their own records); archived records left out; select-only for `authenticated`.
  Core `reports/reports.ts`: `getReports` (fills zero statuses, lists the whole team even with no
  activity, most active first) and `weekSoFar` (Monday to today in the workspace's timezone).
  Page `/reports` (server component; tables with a bar per row; lead statuses link to the
  filtered list), "Reports" nav link. **Decision:** the plan says "leads by stage"; a lead has a
  status (new → converted) and stages belong to deals, so the page shows leads by status and
  deals by stage. `LeadStatus` is now exported from `@leadline/db`. Tests:
  `reports.int.test.ts` (the demo seed loaded for Wed 9 Dec 2026, every number compared with a
  count of the raw rows; a member's totals equal a direct count under their RLS; empty
  workspace; week bounds), `e2e/reports.spec.ts`, and `/`, `/tasks`, `/reports` added to the
  360 px axe sweep. `pnpm check` green (279 unit, 215 integration); E2E 132 passed, 3 skipped.
- **6.6 done (Dec 8):** README rewritten for Phase 1 as it is: what works today, setup in about 30
  minutes (tools with checks, winget line for Windows, `cp .env.example .env.local` then
  `pnpm env:local`, which keeps `DEMO_LOGIN=true`), troubleshooting, sign-ins for both seeds,
  `pnpm demo` and the tunnel (pointing to the runbook), commands, layout, where it's going. The
  old vision README (26-week roadmap, Vercel, Sentry) described plans, not this build. Checked
  on a fresh clone in a temp folder: install, `db:start`, copy + `env:local`, `db:reset`, `dev`;
  the sign-in page showed Dev login and the banner. Following the old steps without the copy
  would have left `DEMO_LOGIN` off (it defaults to false), hence the copy step.
  **Waiting on the owner:** a peer follows the README on their own laptop.
- **Stage 6 gate (Dec 8):** the 10-minute demo script is in `docs/runbooks/demo.md` (as Ayesha on
  Crescent: dashboard, import `messy-leads.xlsx`, Next lead, log a call, convert with a deal,
  add a case, reports). `e2e/stage-6-gate.spec.ts` runs the same steps in a fresh workspace on
  desktop and 360 px (6 of 6 passes repeated). Also run literally against `pnpm demo` (production
  build, demo data) at the LAN address `http://192.168.1.7:3000`: import 110 new / 10 skipped,
  Converted +1, Open cases +1, Ayesha's calls +1, no page errors and no 5xx: **PASS**. Found and
  fixed on the way: a list loaded before an import kept its old count after "Open the list"
  (`fix(imports)` commit); the runbook no longer says the call moves to the contact.
- **CI fixes after the gate (Dec 8):** (1) `lists.spec.ts` clicked an unscoped "Contacts" link;
  the dashboard's empty "Recently viewed" panel (6.4) links to contacts too, so it was ambiguous
  in CI (the seeded admin has no views there). Scoped to the main navigation. (2) `fix(home)`:
  opening a record notes the view in the background; the dashboard now refreshes once that is
  saved (a `dashboard.spec.ts` flake). (3) `fix(5.6)`: two people pressing Next lead at once can
  pick the same lead and the loser retries; with 20 at once on CI one caller lost more than 5
  times and got "no leads" (`claims.int.test.ts`). Each lost try means someone else got a lead,
  so the limit is now 20. Confirmed collisions happen locally by dropping the limit to 1 (2 of 5
  runs failed). CI green on `e3ecac4` (PR #7).

### Dec 7, 2026 (Stage 5 starts)

- Owner deferred the Stage 4 milestone and said go. Branch `feat/phase1-stage-5` (from
  `feat/phase1-stage-4`). Plan as posted and accepted:
  - 5.1 `owner_id` on contacts, companies, leads, deals, cases (backfilled from `created_by`);
    creator owns new records; import "Assign to": me, one person, or round-robin (even split);
    bulk "Assign to…" on lists.
  - 5.2 admins see all; members see what they own; managers see theirs and their team's. Team =
    `memberships.manager_id` (one manager per member), set on the Team page. **Decided: companies
    stay visible to everyone** (shared reference data); ownership limits leads, contacts, deals,
    cases. Timeline and tasks follow their record. Seed spreads owners across the team.
  - 5.3 field-level saves: the form sends only changed fields plus the values they had when it
    opened; the server locks the row and refuses a field someone else changed since, saying who
    and what (from the audit log). Other fields don't clash.
  - 5.4 "Keep mine" / "Take theirs" prompt. 5.5 Supabase Realtime postgres changes (RLS applies)
    plus a presence channel per record. 5.6 `call_claims` + `FOR UPDATE SKIP LOCKED`, 15-minute
    idle expiry renewed by activity, `Clock` provider for tests. 5.7 History panel from the audit
    log with undo through the 5.3 check. 5.8 `pnpm simulate` with N users on separate
    connections, checking lost edits and double claims.
- **5.1 done:** migration `0020_stage_5_owners.sql` (`owner_id` on contacts, accounts, leads,
  deals, cases, backfilled from `created_by`, indexed with the workspace; `imports.assignment`).
  `owned(actor)` in `records/shared.ts` for new records; converting a lead keeps the lead's owner
  on the contact, company and deal. `records/assign.ts` (`assignRecords`: every record a list
  view shows, by search and filters, up to 10,000; audit `<type>.assigned`; `assertMembers`).
  Imports: `imports.run` takes `assign` (`me`, `person`, `round_robin`); the run hands new records
  out in turn (people no longer in the workspace are skipped). Permission `records.assign`
  (admins, managers). Lists: Owner column and Owner filter on every type; "Assign" dialog
  (`components/record-list/assign-list.tsx`); export has an Owner column. Review screen: "New
  leads go to: Me / One person / Shared evenly, in turn, between". E2E helper `addTeammate`.
  Tests: `records/assign.int.test.ts` (100 leads → 25 each), `e2e/owners.spec.ts`.
- **5.2 done:** migration `0021_stage_5_managers.sql` (`memberships.manager_id`),
  `0022_stage_5_visibility_rls.sql` (functions `app.sees_owner`, `app.sees_records`,
  `app.sees_interaction`, `app.unseen_matches`; policies for timeline entries, attachments,
  transcripts, consents and tasks) and `0023_stage_5_visibility_fast.sql` (contacts, leads, deals,
  cases: the same rule written with `app.my_workspaces(role)` and `app.my_team()` as
  once-per-query sets. **The first version called a function per row: a member counting 5,000
  contacts took ~280 ms; now ~3 ms.** Keep RLS conditions in this form.) Rules: admins all;
  managers theirs, their team's and unowned; members their own; companies everyone; timeline
  entries visible when any record they're filed under is (company-only entries to everyone);
  tasks to their creator, whoever can see the assignee, or anyone who can see the linked record.
  Services: `setManager` (admins; manager must have the manager role), `assertAssignable`
  (managers give records only to themselves and their team). Import matching also finds records
  the importer can't see (`app.unseen_matches`) and skips those rows ("Already in Leadline as
  someone else's lead…") instead of duplicating them. Team page: "Manager for …" per member.
  Seed: records belong to whoever added them, a deal or case to whoever owns its contact,
  members report to the manager, each person's seeded tasks are with their own contacts.
  Tests changed because members no longer see everything: dashboard, schema, workflow,
  permissions (search: only the admin sees another member's contact), `saved-views.spec.ts`
  (now as the admin), `seed-roles.spec.ts`. New: `tenancy/visibility.int.test.ts` (per role),
  `e2e/visibility.spec.ts`.
- **5.3 done:** update schemas take `expected` (the changed fields as the editor saw them when
  the record opened); every update service calls `assertUnchanged` (`records/shared.ts`) right
  after locking the row: a field whose stored value differs from `expected` is refused with a
  `ConflictError` whose `details.clashes` lists field, current value, who changed it and when
  (from the audit log). Blank/null/missing compare equal; custom fields per key. The edit form
  sends `expected` instead of the whole-record `version` (still accepted by the API), so edits to
  different fields never clash. tRPC's `errorFormatter` puts the clash in `error.data.conflict`
  for the 5.4 prompt. Test: `records/clash.int.test.ts`.
- Paused after 5.3 at the owner's request (5.1 to 5.3 committed and pushed). Resumed the same
  day; the owner asked about hosting a demo on Azure and decided to wait: **no hosting until
  after Stage 6** (the plan's demo route is 6.2 LAN + 6.3 Cloudflare tunnel).
- **5.4 done:** `components/record-form/conflict-prompt.tsx`, shown in the edit form when a save
  clashes: per field "Yours" and "Theirs (who, when)", focus moves to its heading, Save is off
  until the person chooses. **Keep mine** treats their values as seen and saves again (still
  checked, so a third person's change would clash again; _not_ a blind overwrite as first
  planned). **Take theirs** puts their values in the form and keeps the person's other edits
  for them to save. The form now diffs against a `base` that moves on after a clash instead of
  the opening values. `clashFormValues` / `clashFieldName` in `fields.ts`; `TYPE_NAMES` moved to
  `fields.ts` (the prompt importing it from quick-add made a cycle). Server: `FieldClash` gains
  `theirsLabel` (the linked company/contact name for `accountId` / `contactId`) and `changedAt` is
  ISO 8601 UTC (was Postgres text, which browsers don't parse reliably); `FieldClash` exported
  from core. Tests: `fields.test.ts`, `clash.int.test.ts` (link name, ISO time),
  `e2e/conflict.spec.ts` (two browser sessions: take theirs, then keep mine; axe).
  `pnpm check` green (254 unit, 195 integration).
- **5.5 done:** migration `0024_stage_5_realtime.sql`: contacts, accounts, leads, deals, cases in
  the `supabase_realtime` publication (Realtime applies each subscriber's own RLS to changes);
  `app.sees_topic(topic)` (security **invoker**, so it follows the 5.2 rules) and policies
  `record_presence_receive` / `record_presence_send` on `realtime.messages`: presence on the
  private channel `record:<type>:<id>` only for people who can see that record. Web:
  `lib/supabase/browser.ts` (browser client, Realtime only), `components/record-detail/
live-record.tsx` (server: the signed-in member) + `live-record-client.tsx` (a public
  `changes:<type>:<id>` channel for UPDATEs that calls `router.refresh()`; a private presence
  channel keyed by user id; "Sara is viewing" as a `role="status"` line under the title).
  `EditRecord`'s form is keyed on the record id only (was id + version): a live refresh must not
  wipe a form someone is typing in; the dialog content mounts on open anyway. Tests:
  `tenancy/realtime.int.test.ts` (who may join a channel, as Realtime asks it),
  `viewing-text.test.ts`, `e2e/live.spec.ts` (presence both ways, a saved change shows in the
  other browser with no page load, an open form keeps its typing, leaving drops the name).
  `pnpm check` green (258 unit, 197 integration); full E2E 110 passed on the dev server (one
  cold-compile timeout in `dashboard.spec.ts`, passes 3/3 on rerun); key specs green on the
  production build. Live updates cover detail pages only; lists don't update live (not needed
  by the plan).
- **5.6 done:** table `call_claims` (migration 0025; one row per lead, unique `lead_id`, holder,
  `claimed_at`, `expires_at`; composite FK to the lead in its workspace, cascade) and RLS (0026:
  workspace members see every claim; insert/update only as yourself on a lead you can see;
  delete only your own). Taking over an _expired_ claim is decided by the service with its
  `Clock`, not by RLS on `now()`, so tests can move time. Core `queue/claims.ts`: `nextLead`
  (releases your claim, then `SELECT … FOR UPDATE OF l SKIP LOCKED` on leads you can see:
  `new`/`contacted`, not archived or converted, no live claim, never-contacted first then oldest
  contact; insert ... on conflict (lead_id) do update **where expired**; retried up to 5 times if
  someone claimed the pick a moment earlier), `releaseClaim`, `claimFor`, `renewClaim` (called by
  `logActivity` for an entry on a lead: another 15 minutes from now). **"Next" skips the lead you
  are leaving**, else it handed the same lead straight back (it's the longest waiting). Claims
  aren't audited (working state). Permission `leads.call` (everyone). tRPC `queue.next/claim/
release`. UI: "Next lead" on /leads and on a lead's page; `DetailPage` gained a `notice` slot
  for "You're calling this lead … Release" / "Sara is calling this lead" (refetched every 30 s).
  Tests: `queue/claims.int.test.ts` (20 parallel requests on 20 connections with committed data,
  cleaned up after: 20 different leads, stable 5/5; fake clock expiry and renewal; ordering;
  RLS), permission test, `e2e/queue.spec.ts`. `pnpm check` green (261 unit, 202 integration);
  full E2E 114 passed on the production build. Dev-server E2E: one cold-compile timeout on a
  detail page per full run (detail pages now bundle supabase-js); passes on rerun.
- **5.7 done:** migration 0027 (`app.sees_entity`, security invoker; policy
  `audit_log_select_records`, see Decisions). Core `history/history.ts`: `recordHistory` (latest
  100 audit entries for the record, newest first; field-level changes with stored columns mapped
  back to form names, phoneRaw → phone, derived columns left out, custom fields one by one;
  names for company/contact/pipeline/stage/status/priority/owner ids under the reader's RLS) and
  `undoChange` (only `<type>.updated` entries: the old values go back through `updateRecord` with
  the new values as `expected`, so a field changed since is refused with who; then a
  `<type>.undone` entry `{ undoOf }`; one transaction, each step as the actor; a second undo is a
  ConflictError). History folds the undo's own update into the "undid the change from …" entry
  and marks the original "Undone". tRPC `history.list/undo`; `components/history/
history-section.tsx` on every detail page (right column, last). Edits and live updates
  invalidate it. Tests: `history/history.int.test.ts`, permission test, `e2e/history.spec.ts`.
  `pnpm check` green (263 unit, 207 integration); full E2E 116 passed on the production build.
- **5.8 done:** `pnpm simulate -- --users N --minutes M [--contacts K] [--keep]`
  (`apps/web/scripts/simulate.ts`, engine `apps/web/src/simulate/run.ts`, checks `checks.ts`).
  It makes its own workspace (N admins, so everyone works one list; 2N contacts, 20N leads),
  gives each person their own connection, and for M minutes each does random work: edit 1-2
  contact fields after a pause with the form open (a clash is settled by keep mine or take
  theirs, 50/50), Next lead + log a call + sometimes Release, notes, undo a recent change. Then:
  **lost edits** = a successful save with no audit entry by that person, or whose audited old
  value isn't what they had seen; **double claims** = Next lead handing a lead someone still
  holds (tracked live; a lead is marked let go _before_ the release call, so races don't count);
  any unexpected error also fails it. Deletes the workspace and users afterwards; refuses a
  non-local DATABASE_URL. Proven to catch a real bug: with the 5.3 `expected` check removed it
  reported 78 lost edits in 15 s. **Run: 10 users x 5 min PASS** (15,685 actions, 580 clashes:
  311 kept mine, 269 took theirs; 0 lost edits, 0 double claims, 0 errors).
  Node 26 type stripping can't run TypeScript parameter properties, so `core` uses declared
  fields instead (errors, http, fake auth admin) and the base tsconfig now has
  `erasableSyntaxOnly` to keep it that way. Tests: `checks.test.ts` (the checks catch what they
  look for), `run.int.test.ts` (3 people, 3 s).
- **Stage 5 gate (Dec 7, 2026):** simulator 3 runs in a row, 10 people x 5 min each: **PASS** x3
  (clashes 571 / 561 / 578, about half kept mine and half took theirs; 0 lost edits, 0 double
  claims, 0 errors). CI green on every push. **Waiting on the owner:** 4 people on 4 devices on
  the same network for 30 minutes. Caveat: the browser talks to Supabase at
  `NEXT_PUBLIC_SUPABASE_URL` (`127.0.0.1`), which other devices can't reach, so Realtime (live
  updates, "who's viewing") won't work on them until the app and Supabase are served on the
  laptop's LAN address, which is task 6.2 (`pnpm demo`). Options: do this check after 6.2, or set
  the LAN address by hand now.

### Dec 7, 2026 (Stage 4, part 2)

- Resumed with 4.4 half-built and uncommitted; finished it, then built 4.5 to 4.9, one commit per
  task. `pnpm check` green (251 unit, 182 integration); E2E 104 passed on the dev server and the
  production build; CI green on PR #5. The 50,000-row timing check is `pnpm test:speed` (37 s).
- Stopped at the Stage 4 gate: it needs the owner's real lead sheets.

### Dec 4, 2026 (Stage 2, part 3)

- Resumed after the pause. Built 2.5 (saved views), 2.6 (detail pages), 2.7 (quick-add), 2.8 (custom fields), 2.9 (lead conversion) and 2.10 (pipelines and case settings). Stage 2 gate passed (CI green).

### Dec 4, 2026 (Stage 2, part 2)

- Owner said to keep working, stop near the usage limit, and log everything. Started 2.4: record
  seed, list service, records router, list UI.
- TanStack Table is on v9 (since Aug 2026). Its bundled guidance in
  `node_modules/@tanstack/react-table/skills` documents the v9 API (`useTable`, `tableFeatures`,
  `createColumnHelper<typeof features, Row>`, controlled `state` + `on…Change`).

### Dec 4, 2026 (Stage 2, part 1)

- Posted the Stage 2 schema, then built 2.1 to 2.3 on `feat/phase1-stage-2`.

### Dec 4, 2026 (Stage 1)

- Installed Node.js 26.14.0 LTS. Pushed Stage 0, opened PR #1; CI passed (3m17s); ticked 0.10
  and the Stage 0 gate.
- Built Stage 1 tasks 1.1–1.7 on `feat/phase1-stage-1`, one commit per task.
- CI caught that lint needs Next's generated route types: `pnpm check` now typechecks first.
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
