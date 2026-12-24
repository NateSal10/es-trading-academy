# ShadowWick

Practice index futures without risking money. Trade ES, NQ, MES and MNQ on live (delayed) charts or replay an earlier day, and keep to a prop account's loss limits.

## What it does

- **Practice**: candles from 1 minute to 1 day with indicators, tinted Asia, London and New York sessions, and drawing tools. Market, limit, stop and stop-limit orders with a stop, a target and an optional trailing stop. An open trade survives a reload and is checked against everything that traded while you were away.
- **Replay**: step or play through past sessions and trade them as they unfold. Only finished candles are ever shown.
- **Your profile**: change your password, download everything you've made, or delete your account and all of it.
- **Dashboard**: balance against the drawdown floor and profit target, daily results, a calendar with jobs, CPI and Fed days, and every trade.

Prices come from Yahoo Finance and run about 10 minutes behind. If Yahoo can't be reached, futures charts fall back to simulated prices and say so.

## Run it

You need Node 20.19 or newer and a [Supabase](https://supabase.com) project.

```bash
npm install
cp .env.example .env   # then fill in the Supabase values
npm run dev            # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Unit tests for the order engine, charts, accounts and dates |
| `npm run test:e2e` | Browser tests that place and close real orders in the interface |

The browser tests replace Supabase and Yahoo with stand-ins, so they need no accounts or network. Run `npx playwright install chromium` once first.

## Database

Three tables, each with one row per user: `user_settings`, `accounts` and `paper_accounts`. `src/store/sync.js` describes what goes where.

Paste [`supabase/setup.sql`](supabase/setup.sql) into Supabase's SQL Editor and run it. It creates the tables, allows each person their own row and nothing else, caps how big a row can grow, and adds the function that deletes an account. It is safe to run again, keeps everyone's data, and ends with a list of checks that should all say "ok".

Before letting the public in, also set these in Supabase:

- **Authentication, Emails, SMTP**: your own email sender. The built-in one is for testing and only writes to people on your own Supabase team, so nobody else could sign up with an email address. A Gmail address with an app password works to begin with (`smtp.gmail.com`, port 587). Then raise **Authentication, Rate limits, Emails sent**.
- **Authentication, Emails, Templates**: our own wording, which sends a code instead of a link. Gmail files Supabase's standard messages as spam, where links don't work.

  | Template | Subject | Message |
  | --- | --- | --- |
  | Confirm sign up | `{{ .Token }} is your ShadowWick code` | [`supabase/emails/sign-up.html`](supabase/emails/sign-up.html) |
  | Reset password | `{{ .Token }} is your ShadowWick password code` | [`supabase/emails/password.html`](supabase/emails/password.html) |
- **Authentication, Sign in / Providers, Email**: a minimum password length of 8, and leaked password protection if your plan has it.
- **Authentication, URL configuration**: the site's address as the Site URL.

## Deploy

Vercel builds `main` on every push. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the project settings, and `VITE_SUPPORT_EMAIL` if you want an address on the terms and privacy pages (without it they point to this repository's issues). `api/yahoo.js` runs as a serverless function. It only forwards chart requests, and only 300 a minute from any one visitor.

`vercel.json` holds the security headers. If you use another Supabase project, change its address there too, or the browser will refuse to connect to it.
