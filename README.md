# Hearth — household finance

**Live app:** https://fredythekkekkara.github.io/hearth-finance/

![Overview](docs-screens/desk-overview.png)

A web app for a couple (or a growing family) to run home, car, personal and savings money together, with your own Google Sheet as the database. It is hosted free on GitHub Pages and works on laptops and phones; you can add it to the home screen like an app.

## What it does

| Page | What you get |
|---|---|
| **Overview** | Animated money-flow diagram (each person's money → home, car, personal, savings, unspent), KPIs, a six-month trend, spending by division, and fair-share and budget snapshots. A lens switches between everyone, the shared pool, or one person. |
| **Activity** | Every transaction for the month, searchable and filterable. Tap one to recategorise it or change who it belongs to. |
| **Import** | Upload a CSV, Excel or PDF statement. Columns are detected automatically, then every line gets a suggested category. You review each line (one by one with keyboard or swipe, or as a list) before anything is saved. Duplicates are flagged. Your confirmations are remembered, so next month is mostly pre-filled. |
| **Budget & forecast** | Monthly budgets per category for the shared pool or one person. Budget vs actual bars are split by who paid, with overspend hatched in red. Also: "who carried the budget" (each person's agreed slice vs what they paid), overspend by who paid, month-end projection, categories heading over budget, and a six-month forecast. |
| **Fair share** | Agree contribution percentages (or match them to your incomes). See expected vs paid, a settle-up suggestion with a "record payment" button, each month's share of the pool against the agreed line, a running balance, and shared costs by category and payer. |
| **Savings** | Shared and personal goals with progress rings, pace, an estimated finish date and the deadline gap. Also savings growth over the year and who funded the shared goals. |
| **Settings** | People (add more as the family grows), currency, theme, custom categories, learned shops, Google Sheet connection, backup and restore. |

## 1. Put it on GitHub Pages

1. Create a new GitHub repository (it can be private if your plan supports Pages for private repos, otherwise public; your *data* is never in the repo).
2. Push this folder to the `main` branch.
3. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. The included workflow (`.github/workflows/deploy.yml`) builds and publishes on every push. Your app will be at `https://<your-user>.github.io/<repo>/`.

## 2. Connect your Google Sheet

1. Create a blank Google Sheet in your Drive.
2. **Extensions → Apps Script**. Replace the code with `apps-script/Code.gs`. Save.
3. Select the `setup` function and press **Run**. Approve the permissions. The execution log prints your **access key**.
4. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*. Copy the `/exec` URL.
5. In the app: **Settings → Google Sheet** → paste the URL and key → **Connect**.
6. Press **Copy connect link** and send it privately to your partner. Opening it on their phone or laptop connects that device in one tap.

The sheet gets tabs for Transactions, Budgets, Goals, Rules and Settings, so you can also look at or edit the raw data in Sheets. Changes in the app save to the sheet in the background (queued and retried if you're offline). Opening the app or bringing it back to the foreground pulls the latest from the sheet.

> If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Run locally

```bash
npm install
npm run dev
```

## Notes

- **Security:** the sheet stays private in your Drive. The Apps Script URL answers only requests carrying your access key. Anyone with the key can read and write your data, so share it only with your partner.
- **PDF statements:** text PDFs are parsed line by line (date + amount). Scanned or image PDFs can't be read; use the bank's CSV/Excel export when you can, since it's the most reliable.
- **Saving vs spending:** moving money to a savings goal is a *saving*, not an expense, so it doesn't inflate spending. If you add a contribution by hand and it also appears on a statement, leave the statement line out.
- Built with Vite, React, TypeScript, Tailwind CSS v4, Motion, Recharts, Zustand, PapaParse, SheetJS and pdf.js.
