# TradeForge

Practise index futures without risking money. Trade ES, NQ, MES and MNQ on live (delayed) charts or replay an earlier day, keep to a prop account's loss limits, and backtest entry rules.

## What it does

- **Practice**: candles from 1 minute to 1 day with indicators, session shading and drawing tools. Market, limit, stop and stop-limit orders with a stop, a target and an optional trailing stop. An open trade survives a reload and is checked against everything that traded while you were away.
- **Replay**: step or play through past sessions and trade them as they unfold. Only finished candles are ever shown.
- **Dashboard**: balance against the drawdown floor and profit target, daily results, a calendar with jobs, CPI and Fed days, and every trade.
- **Backtest**: combine entry rules, run them on recent prices, and look at each trade on the chart. Results export to CSV.

Prices come from Yahoo Finance and run about 10 minutes behind. If Yahoo can't be reached, futures charts fall back to simulated prices and say so.

## Run it

You need Node 20.19 or newer and a [Supabase](https://supabase.com) project.

```bash
npm install
cp .env.example .env   # then fill in both values
npm run dev            # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Unit tests for the order engine, backtester, accounts and dates |
| `npm run test:e2e` | Browser tests that place and close real orders in the interface |

The browser tests replace Supabase and Yahoo with stand-ins, so they need no accounts or network. Run `npx playwright install chromium` once first.

## Database

Three tables, each with one row per user and row-level security (`auth.uid() = user_id`): `user_settings`, `accounts` and `paper_accounts`. `src/store/sync.js` describes what goes where.

## Deploy

Vercel builds `main` on every push. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the project settings. `api/yahoo.js` runs as a serverless function and only forwards chart requests.
