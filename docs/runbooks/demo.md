# Demo runbook

How to show Leadline to people in the room or far away. Everything runs on this laptop with
fictional data: a made-up company, **Crescent Packaging**, and its four staff.

## Before the demo (once per session)

1. Start Docker Desktop and wait until it says it's running.
2. In the repo folder:

   ```bash
   pnpm db:start     # the local database (Supabase)
   pnpm env:local    # only the first time: writes .env.local
   ```

## People in the same room (same Wi-Fi)

```bash
pnpm demo
```

It takes 2 to 3 minutes. It:

1. resets the local database to the demo company (`pnpm db:reset --demo`);
2. builds the app the way it would ship (a production build);
3. serves it on port 3000 to the whole network, with one-click sign-in;
4. prints the addresses, for example:

   ```text
   On this computer:    http://localhost:3000
   On the same Wi-Fi:   http://192.168.1.7:3000   <- open this on the other devices
   ```

Give the **same Wi-Fi** address to everyone in the room. They open it in any browser (phone,
tablet, laptop) and click **Sign in as …** under "Dev login". Press **Ctrl+C** to stop.

Every screen shows a yellow **Demo data** banner while one-click sign-in is on.

**It won't wipe real data.** If the database holds anything other than seeded or test accounts
(for example a sheet you imported for real), `pnpm demo` stops and lists it. Then either:

- `pnpm demo -- --keep-data` demos with what's there (no reset), or
- `pnpm demo -- --wipe` deletes it and loads the demo company.

Other options: `pnpm demo -- --skip-build` reuses the last build (quicker restarts).

### If other devices can't connect

- **Same network?** Phones on mobile data, or on a guest Wi-Fi, can't reach the laptop.
- **Windows firewall.** The first time, Windows may ask whether Node.js may accept connections:
  tick the network type you're on and allow it. If you missed the prompt: _Windows Security →
  Firewall & network protection → Allow an app through firewall → Node.js JavaScript Runtime_,
  and tick **Private** and **Public**.
- **Office or hotel Wi-Fi** sometimes stops devices from talking to each other ("client
  isolation"). Use the tunnel below instead, or a phone's hotspot.
- **Wrong address?** If `pnpm demo` lists several, the first is usually right; the others are
  virtual adapters (WSL, Hyper-V).

## People somewhere else (Cloudflare quick tunnel)

A quick tunnel gives the demo a temporary public `https://….trycloudflare.com` address. It's free
and needs no Cloudflare account. The app, live updates included, all goes through it.

1. Install `cloudflared` once:

   ```bash
   winget install --id Cloudflare.cloudflared
   ```

2. Start the demo as above (`pnpm demo`) and leave it running.
3. In a second terminal:

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

4. After a few seconds it prints a box with an address like
   `https://calm-river-example.trycloudflare.com`. Send that link to the viewers. Open it
   yourself first to check it works.
5. When the demo is over, press **Ctrl+C** in both terminals. The address stops working at once,
   and a new one is made next time.

**Anyone with the link can sign in as anyone**, including the admin, while the tunnel is open.
That's why the demo uses only made-up data. Never run a tunnel while real customer data is in the
database, and close it straight after the demo.

## Demo sign-ins

Workspace **Crescent Packaging**. One click under "Dev login", or the email and password
`leadline-demo`.

| Role    | Name          | Email                  | What they see                            |
| ------- | ------------- | ---------------------- | ---------------------------------------- |
| Admin   | Ayesha Khan   | `ayesha@crescent.test` | everything, plus Settings                |
| Manager | Bilal Ahmed   | `bilal@crescent.test`  | their own records and Sara's and Hamza's |
| Member  | Sara Malik    | `sara@crescent.test`   | the records she owns                     |
| Member  | Hamza Qureshi | `hamza@crescent.test`  | the records he owns                      |

The data: 2,000 contacts, about 320 companies, 400 leads in every status, about 200 deals in
every stage, 100 support cases and three months of calls, emails, WhatsApp messages, meetings
and notes. It's the same every time; only the dates move, so the newest activity is always this
morning and "overdue" and "this week" mean something.

## The 10-minute demo script

A walk through the whole customer life, from a spreadsheet of names to a support case. Start
`pnpm demo`, open the app, and sign in as **Ayesha Khan** (admin) under "Dev login". Times are
rough. `e2e/stage-6-gate.spec.ts` runs the same steps on every CI build.

1. **The dashboard (1 min).** Ayesha's tasks for today and her missed callbacks. Point out the
   yellow **Demo data** banner: everything here is made up.
2. **Import a sheet (2 min).** **Leads → Import**, choose
   `packages/testing/fixtures/messy-leads.xlsx` (a typical exported sheet: odd headers, phones
   in six formats, a few broken rows, duplicates) and **Upload**. The columns are matched by
   their names; **Save and check rows**. The review shows what each row will do (new, update,
   skip, error) before anything is saved. **Import**, then **Open the list**. Mention **Undo
   import** on the import page.
3. **Work a lead (1 min).** On **Leads**, press **Next lead**. Leadline hands over the lead that
   has waited longest and marks it "You're calling this lead", so nobody else rings at the same
   time. (Open the same lead as Sara in another browser to show the warning.)
4. **Log a call (1 min).** In **Timeline**, **Log activity → Call**: 6 minutes, "Interested in
   5,000 printed boxes a month. Wants a quote." **Log call**. It's at the top of the timeline,
   with who logged it.
5. **Convert to a customer (2 min).** **Convert lead**, tick **Also open a deal**, amount
   750,000, **Convert lead**. You land on the new contact, with their company, the deal and the
   lead they came from. The lead, linked under "Came from leads", keeps the call on its timeline.
6. **Open a case (1 min).** On the contact, **Add a case**: "First delivery: 200 boxes arrived
   crushed", priority High, **Add case**. Sales and support in one record.
7. **Show reports (2 min).** **Reports**: leads by status (one more converted), deals by stage,
   open cases by status, and this week's activity per person, Ayesha's call included. Sign in as
   Sara to show that a member's reports count only her own records.

If time allows: press **?** for keyboard shortcuts, **Alt+N** to add anything from anywhere, and
search for a word from a call transcript.

## Development data (not for demos)

`pnpm db:reset` (no `--demo`) loads **Northwind Leads** instead: 5,000 contacts for testing list
speed, with `admin@`, `manager@`, `sara@` and `omar@northwind.test` (same password).
`pnpm db:seed` or `pnpm db:seed --demo` reloads just one workspace without a full reset.

With `DEMO_LOGIN=true` in `.env.local` (the default), `pnpm dev` also shows one-click sign-in and
the Demo data banner. A production build never does, except the one `pnpm demo` serves.

## Invitation emails

The local stack catches every email in Mailpit at http://127.0.0.1:54324. Invite someone from
the Team page, open the email there, and follow its link to join.
