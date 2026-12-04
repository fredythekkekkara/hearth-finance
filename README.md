# Hearth — household finance

**Live app:** https://fredythekkekkara.github.io/hearth-finance/

![Overview](docs-screens/desk-overview.png)

A web app for a couple or a growing family to run home, car, personal and savings money together, with your own Google Sheet as the database. It is hosted free on GitHub Pages and works on laptops and phones; you can add it to the home screen like an app.

## Family accounts

Everyone has their own account: a **name and a 4–6 digit PIN**. One person creates the family and becomes its **admin**, then adds the others.

| Role | Can |
|---|---|
| **Admin** | Everything: add and remove people, change roles, reset PINs, connect the Google Sheet, send invite links. |
| **Member** | Import statements, add and edit transactions, budgets and goals. Can also change family settings (name, currency, categories, contribution split) when the admin allows it, which is on by default. |
| **Viewer** | Sees everything and changes nothing. Good for children. |

- **First launch:** *Create a family* (your account, then the family name and currency, then the people, then the split) or *Join my family* (with the admin's invite link).
- **Sign in:** pick yourself and enter your PIN. Hearth signs out after 15 minutes without use, so a shared device asks again.
- **Family page:** people and roles, PIN changes and resets, family settings, the invite link, and a "who can do what" table.
- The family must always keep at least one admin.

## Multiple accounts and transfers

List every account and card on the **Family page → Bank accounts**: whose it is (a person, or *Joint* for a shared account), its type, and words that identify it on other statements (bank name, nickname, last digits). Then import **one statement per account**.

| On the statement | Hearth records it as | Counts as income/spending? |
|---|---|---|
| Moving money between your own accounts (e.g. AIB → Revolut) | Transfer between own accounts | No |
| Paying off your own credit card | Transfer between own accounts (the card statement has the real spending) | No |
| Moving money into your savings account | Saving (toward the account's goal) | Saving |
| Sending money to a family member (e.g. "To ANNA THOMAS") | Family transfer | No. In fair share it counts as the giver paying the receiver, so if Anna spends it on shared costs, the giver gets the credit. |
| Paying into the joint account | Contribution to the shared pool | No. Spending *from* the joint account is credited to whoever funded it that month, in proportion to what each paid in. |

- **No double counting:** when you import the other side of a transfer (your Revolut statement, or your partner's statement showing "From FREDY"), Hearth matches it to the line already saved (same amount, within 4 days) and leaves it out by default.
- **You stay in charge:** every line has a type picker (Spending, Income, Saving, Transfer) with a plain explanation of how it will be counted. Lines Hearth isn't sure about are marked *please check*.

## Claude categorising (optional)

In the importer, **Categorise with Claude** asks Claude Haiku (`claude-haiku-5-5`) to suggest a type (spending, income, saving or transfer), a category and an owner for every line.

- **It only labels lines.** Amounts, dates and descriptions are never taken from Claude. Each answer is matched to an existing line by number, lines can't be added or removed, and lines already left out (duplicates, the other side of a transfer) aren't sent, so nothing is counted twice. Answers that don't fit your categories or people are ignored. Money in can't be relabelled as spending (it becomes a refund) and money out can't become income.
- **You still check every line** before saving; Claude's suggestions are marked *Claude* with a short reason.
- **Three ways to run it:**
  1. **Family key (recommended):** an admin pastes an API key in **Settings → Claude categorising → Save to sheet**. It's stored in the Apps Script's properties, every call goes through the sheet, and the key never reaches anyone's phone. The model and settings are fixed in the script, and there's a cap of 200 requests per day.
  2. **Key on this device:** for a family without a sheet. The key is kept in that browser only.
  3. **Copy & paste:** no key needed. Copy the request, paste it into the Claude app, and paste the reply back.
- Get an API key in the Claude Console (platform.claude.com → API keys). API use is billed there, separately from a Claude app subscription; a month's statement costs well under one cent with Haiku.
- What's sent to Anthropic: each line's date, amount and description, plus your category names, family first names and account names.

## Deleting in bulk

**Activity → Bulk delete** (or **Select** to tick lines) removes: the ticked lines, everything shown, a whole month, **one statement import** (handy for undoing a test import), the sample data, or everything (admins only). It always asks for **your PIN**. With a sheet connected, the sheet itself checks the PIN, counts wrong tries, and refuses to delete more than 20 rows without that confirmation.

## What it does

| Page | What you get |
|---|---|
| **Overview** | Animated money-flow diagram (each person's money → home, car, personal, savings, unspent), KPIs, a six-month trend, spending by division, and fair-share and budget snapshots. A lens switches between everyone, the shared pool, or one person. |
| **Activity** | Every transaction for the month, searchable and filterable. Tap one to recategorise it or change who it belongs to. |
| **Import** | Upload a CSV, Excel or PDF statement. Columns are detected automatically, then every line gets a suggested category. You review each line (one by one with keyboard or swipe, or as a list) before anything is saved. Duplicates are flagged. Your confirmations are remembered, so next month is mostly pre-filled. |
| **Budget & forecast** | A budget for each month (pick the month at the top; edits change only that month, with copy-from-last-month, reset and a default for unchanged months), per category for the shared pool or one person. Budget vs actual bars are split by who paid, with overspend hatched in red. Also: "who carried the budget" (each person's agreed slice vs what they paid), overspend by who paid, month-end projection, categories heading over budget, and a six-month forecast. |
| **Fair share** | Agree contribution percentages (or match them to your incomes). See expected vs paid, a settle-up suggestion with a "record payment" button, each month's share of the pool against the agreed line, a running balance, and shared costs by category and payer. |
| **Savings** | Shared and personal goals with progress rings, pace, an estimated finish date and the deadline gap. Also savings growth over the year and who funded the shared goals. |
| **Family** | People, roles, PINs, family settings, invite link. |
| **Settings** | Theme, custom categories, learned shops, Google Sheet connection (admin), backup and restore. |

## 1. Put it on GitHub Pages

1. Create a new GitHub repository (it can be private if your plan supports Pages for private repos, otherwise public; your *data* is never in the repo).
2. Push this folder to the `main` branch.
3. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. The included workflow (`.github/workflows/deploy.yml`) builds and publishes on every push. Your app will be at `https://<your-user>.github.io/<repo>/`.

## 2. Connect your Google Sheet (admin, once)

1. Create a blank Google Sheet in your Drive.
2. **Extensions → Apps Script**. Replace the code with `apps-script/Code.gs`. Save.
3. Select the `setup` function and press **Run**. Approve the permissions. The execution log prints your **family key**.
4. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*. Copy the `/exec` URL.
5. In Hearth, signed in as the admin: **Settings → Google Sheet** → paste the URL and the family key → **Connect**. Your family and everything on this device are copied into the sheet.
6. **Copy invite link** (Settings or Family page) and send it privately to each family member. They open it on their phone or laptop, tap their name and enter their PIN.

The sheet gets tabs for **Accounts** (people), Transactions, Budgets, Goals, Rules and Settings. Changes save in the background (queued and retried when offline), and opening the app pulls the latest data.

**How it's protected**
- The family key only lets a device reach the sheet. Every read and write also needs a session, and only a correct PIN gives one.
- PINs are stored in the sheet as salted SHA-256 hashes, checked by the script, and never sent back to any device.
- 5 wrong PINs lock that account for 15 minutes.
- Roles are enforced by the script itself, not just hidden in the app.
- Forgotten admin PIN: in the Apps Script editor, run `resetPinByName("Your name", "1234")`. To end every session, run `signEveryoneOut`.

> If you change `Code.gs` later (recent versions added bulk-delete confirmation, Claude categorising and per-month budgets), paste it in again and use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Run locally

```bash
npm install
npm run dev
```

## Notes

- **Security:** the sheet stays private in your Drive. A sheet-less family on a single device keeps PIN hashes in that browser's storage; a 4-digit PIN guards against casual access, not against someone with the device and developer tools.
- **PDF statements:** text PDFs are parsed line by line (date + amount). Scanned or image PDFs can't be read; use the bank's CSV/Excel export when you can, since it's the most reliable.
- **Saving vs spending:** moving money to a savings goal is a *saving*, not an expense, so it doesn't inflate spending. If you add a contribution by hand and it also appears on a statement, leave the statement line out.
- Built with Vite, React, TypeScript, Tailwind CSS v4, Motion, Recharts, Zustand, PapaParse, SheetJS and pdf.js.
