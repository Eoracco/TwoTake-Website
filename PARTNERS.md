# TwoTake Partners

The creator affiliate program that lives on the TwoTake website.

| Page | What it is |
|---|---|
| `/partners` | Creators apply and get a link, a code and a private dashboard link |
| `/partners/dashboard` | A creator's clicks, downloads, Pro customers and payouts |
| `/partners/admin` | Owner view: approve partners, mark payouts as paid, change the terms |
| `/@handle` | A creator's link. Counts the click, then opens TwoTake on the App Store |

## How the numbers are produced

- **Clicks** are counted by `api/go.js` when someone opens `/@handle`. Bots and repeat clicks within 10 minutes are left out.
- **Downloads** come from App Store Connect once a day (`api/cron-apple.js`). They are about two days late and run low, because Apple only counts people who share analytics.
- **Earnings** come from purchases the TwoTake app reports to `api/purchase.js` together with the creator code the customer typed. Each purchase carries Apple's signature, which is checked before anything is recorded. Renewals and refunds arrive through `api/apple-notify.js`.

## Environment variables (set in Vercel)

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Everything. Added automatically by the Neon integration |
| `ADMIN_PASSWORD` | Signing in to `/partners/admin` |
| `APPLE_PROVIDER_TOKEN` | Attributing downloads to creators (the `pt=` number from an App Store Connect campaign link) |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY` | The daily download sync |
| `CRON_SECRET` | Lets Vercel's daily cron call the sync |
| `RESEND_API_KEY` | Email: a note to the owner for each new creator, and (with a sender on a verified domain, set in the admin page) a welcome email and dashboard-link recovery for creators |

The admin page lists whatever is still missing.

## Working on it locally

```
npm install
npm test
npm run dev
```

`npm test` runs the whole flow against an in-memory database. `npm run dev` serves the site at http://localhost:4173/partners with the admin password `dev-password`.

The download sync has not been run against Apple's live API yet. Check the "last sync" line on the admin page after the first real run.
