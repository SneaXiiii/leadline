# Demo runbook

Everything here is local: fictional data on your own machine.

## Load the demo workspace

```bash
pnpm db:start   # Docker must be running
pnpm db:reset   # wipe the local database, migrate, and seed
pnpm dev        # http://localhost:3000
```

`pnpm db:seed` reloads just the seed (it removes and recreates its own workspace and users).

## Seeded sign-ins

Workspace: **Northwind Leads**. Every seeded user's password is `leadline-demo`.

| Role    | Email                    | Name          |
| ------- | ------------------------ | ------------- |
| Admin   | `admin@northwind.test`   | Ayesha Admin  |
| Manager | `manager@northwind.test` | Bilal Manager |
| Member  | `sara@northwind.test`    | Sara Member   |
| Member  | `omar@northwind.test`    | Omar Member   |

With `DEMO_LOGIN=true` in `.env.local` (the default in `.env.example`), the sign-in page also
shows one-click **Dev login** buttons for every local user. Production builds never show them.

## What each role sees (Stage 1)

- **Admin:** the dashboard; Team page with invite form, role controls and pending invitations.
- **Manager and member:** the dashboard; Team page as a read-only list.

## Invitation emails

The local stack catches every email in Mailpit at http://127.0.0.1:54324. Invite someone from
the Team page, open the email there, and follow its link to join.

The 10-minute demo script arrives with task 6.6.
