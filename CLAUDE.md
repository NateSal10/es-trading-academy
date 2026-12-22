# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Commands

```bash
npm run dev        # http://localhost:5173
npm run build
npm run lint
npm test           # Vitest, tests/
npm run test:e2e   # Playwright, e2e/ (builds and serves on port 4179)
```

Run all four checks before pushing. Anything that touches orders, fills or P&L needs a case in `tests/engine.test.js` and, if a person can see it, in `e2e/trading.spec.js`.

## Shape

Single-page React 19 app built with Vite. Three tabs (`dashboard`, `practice`, `backtest`) kept in the URL hash by `useTab` in `src/lib/hooks.js`. No router, no CSS framework, no component library.

- `src/lib/`: plain JavaScript with no React or browser state. Test this directly.
  - `trading/engine.js`: order rules and fills. `trading/account.js`: `summarize()` works out every balance, limit and statistic from the trade list.
  - `feed/`: polling, caching and shaping prices. `feed.js` never mixes real and simulated prices for one symbol.
  - `backtest/`: rule definitions, the runner, metrics and CSV.
  - `chart/`: price zones, the time axis and canvas layers for lightweight-charts.
  - `time.js`: all Eastern-time maths. `format.js`: all number formatting.
- `src/store/index.js`: accounts, trades and settings. `desk.js`: the chart, ticket, live order and replay. `sync.js`: the only file that knows table names. `migrate.js`: reads data from older versions.
- `src/components/`: one folder per page, plus `chart/` and `ui/`.
- `api/yahoo.js`: Vercel function. `dev/yahoo-plugin.js` runs the same code in the Vite dev and preview servers.

## Rules that are easy to break

**Money**
- Balances are never stored as truth. Change trades, and let `summarize()` do the rest.
- A trading day runs 6 PM to 5 PM ET. Use `tradingDay` / `tradingDayOf`, never `toISOString().slice(0, 10)`.
- `pnl` and `r` always have the same sign. Show money with `signedMoney`, which uses a real minus sign.
- Point values and tick sizes come from `src/lib/instruments.js`.

**Fills**
- Judged on 1-minute bars for live orders, whatever the chart shows. The bar an order was placed in only counts from that moment on (`cursorAt`, `barsSince`).
- If one bar touches both the stop and the target, the stop wins. A bar that opens beyond a level fills at its open.
- A trailing stop only moves on what earlier bars did.
- Replay shows finished candles only, and passes every skipped candle through the engine.

**Saving**
- Nothing is written to Supabase until that user's data has been read (`ready`). Failed saves stay in `dirty` and retry.
- `loading` must be false before treating someone as signed out, or their unsaved work is cleared.
- Extra settings live under `user_settings.indicators.__workspace`, so no schema change was needed.

**lightweight-charts v5**
- `addSeries(SeriesClass, options, paneIndex)`; custom drawing through `attachPrimitive` and `useMediaCoordinateSpace`.
- Bars are given to the chart in Eastern wall-clock time so day breaks land correctly. Convert at the edge, in `Chart.jsx` only.

## Interface

Based on a pit trader's cards: blue means buy, long or profit; red means sell, short or loss; yellow marks what is selected. Primary buttons are ink. The order ticket is the one loud element, so keep everything around it flat.

- Tokens are at the top of `src/styles/base.css` with light and dark values. Don't write colours in components.
- One typeface, Archivo, using its width axis. Use the `num` class wherever figures line up.
- Sentence case, plain words, no all-caps labels, and messages that say what to do next.
- Must work at 360px wide, by keyboard, and with reduced motion.

## Prop account rules (Alpha Futures Zero 50K)

Daily loss $1,000. Max drawdown $2,000, trailing from the highest balance. Target $3,000. Three contracts at most. When funded, no single day may make more than 40% of total profit. `propRules()` scales these for other sizes.

## Yearly upkeep

`src/data/economicCalendar.js` holds release dates through 2027. Add the next year when the BLS and the Fed publish theirs.

## Deploy

Vercel deploys `main` automatically. Needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
