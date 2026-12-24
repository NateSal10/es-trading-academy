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

Single-page React 19 app built with Vite. Two tabs (`dashboard`, `practice`) kept in the URL hash by `useTab` in `src/lib/hooks.js`. No router, no CSS framework, no component library.

- `src/lib/`: plain JavaScript with no React or browser state. Test this directly.
  - `trading/engine.js`: order rules and fills. `trading/account.js`: `summarize()` works out every balance, limit and statistic from the trade list.
  - `feed/`: polling, caching and shaping prices. `feed.js` never mixes real and simulated prices for one symbol.
  - `chart/`: price zones, the time axis and canvas layers for lightweight-charts.
  - `time.js`: all Eastern-time maths. `format.js`: all number formatting.
- `src/store/index.js`: accounts, trades and settings. `desk.js`: the chart, ticket, live order and replay. `merge.js`: joins this device's changes with the cloud's. `sync.js`: the only file that knows table names. `migrate.js`: repairs saved data and reads older versions.
- `src/components/`: one folder per page, plus `chart/` and `ui/`.
- `api/yahoo.js`: Vercel function. `dev/yahoo-plugin.js` runs the same code in the Vite dev and preview servers.
- `terms.html`, `privacy.html`, `404.html`: plain pages styled by `src/legal.js`. `dev/contact-plugin.js` fills in how to reach us.
- `supabase/setup.sql`: the whole database set-up, safe to run again. Change tables or access rules there, never only in the dashboard. `supabase/emails/`: the wording of the emails, with their subjects in the README. Supabase keeps its own copy, so change both.

## Rules that are easy to break

**Money**
- Balances are never stored as truth. Change trades, and let `summarize()` do the rest.
- A trading day runs 6 PM to 5 PM ET. Use `tradingDay` / `tradingDayOf`, never `toISOString().slice(0, 10)`.
- Breaking the drawdown limit, or the daily limit for that day, sticks even if the money is won back.
- `pnl` and `r` always have the same sign. Show money with `signedMoney`, which uses a real minus sign.
- Point values and tick sizes come from `src/lib/instruments.js`.

**Fills**
- Judged on 1-minute bars for live orders, whatever the chart shows. The bar an order was placed in only counts from that moment on (`cursorAt`, `barsSince`).
- If one bar touches both the stop and the target, the stop wins. A bar that opens beyond a level fills at its open.
- When one bar could have gone two ways, assume the worse one for the trader.
- Pass the desk's whole quote (`useDeskPrices()`) to `submit`, `amend` and `closePosition`. Its `blocked` says why live prices can't be traded on.
- A trade stays on the contract month and price source it was opened on (`samePrices`, `pinContract`).
- A trailing stop only moves on what earlier bars did.
- Moving a waiting order goes through `moveOrder`, which shifts the stop and target by the change in `expectedFill`, so its risk never changes. The drag preview uses it too.
- Size limits use `expectedFill`, not the price typed, and are checked again when a waiting order moves.
- `canTrade` decides whether live orders are possible. Stocks have their own hours and early closes (`stocksOpen`). Yahoo runs about 10 minutes behind, so prices still arriving doesn't mean the market is open.
- Replay shows finished candles only, judged by when they were fetched (`updatedAt`) and not by the time now. It waits for fresh candles after a change of timeframe, and passes every skipped candle through the engine.
- Yahoo's hourly candles start on the hour for futures and at 9:30 for stocks (`candleStart`).

**Saving**
- Every change goes through `change(touched, update)` in `store/index.js`, naming the records it touched. They stay in `pending` until a save succeeds.
- A save always reads the cloud's copy first and lays only the pending records over it, so other tabs and devices aren't overwritten. A failed read never writes.
- A row is only written if its `updated_at` is still the one that was read. Otherwise the save reads and merges again.
- Settings and trades are separate rows, and each clears its own pending records as soon as it lands. On a first save the account list goes before the trades.
- `settled` remembers what was saved lately, so open tabs don't hand each other the same change for ever.
- `savedAt` on a trade, not `date`, says whether it was made before or after a reset. Anything from before the reset is dropped on every merge, whatever the cloud's trades still say.
- `legacy` holds what an earlier version left on this device. It counts as unsaved work, and the upgrade is worked out again on each try until it has been saved.
- What is kept in the browser is still named `tradeforge-…`, after the product’s earlier name. Renaming it would lose people’s unsaved work.
- `loading` must be false before treating someone as signed out, or their unsaved work is cleared.
- Extra settings live under `user_settings.indicators.__workspace`, so no schema change was needed. `rules` there belongs to a backtest page that has been removed. It is only carried along.
- `sessions.shaded` says the saved session choices were made since shading went on by default. Without it they are turned on once (`withSessions`).

**Strangers use this**
- The browser key is public, so the row-level security in `supabase/setup.sql` is all that keeps people out of each other's data. A new table needs its own rule there.
- `vercel.json` names every address the browser may talk to. `dev/headers-plugin.js` sends the same headers in the browser tests, so a new service fails there first.
- `api/yahoo.js` is open to the internet. It answers only the chart requests the app makes, refuses unknown parameters because they would get past the cache, and never passes on Yahoo's own error text.
- Google won't sign anyone in inside TikTok, Instagram and other apps' browsers (`inAppBrowser`), so email has to keep working there.
- Emails carry a code to type in, never a link. Gmail files link emails like these as spam and turns the link off, and a link would open outside the app someone signed up in. `savedWait` brings the code box back if that app's browser starts again.
- Links in older emails still work, in any browser, which rules out the PKCE flow.
- Deleting an account goes through `delete_my_account()` in the database, then `forget()` clears this device. If the first fails, nothing is cleared.
- If what we store or who we send it to changes, `privacy.html` has to say so.

**lightweight-charts v5**
- `addSeries(SeriesClass, options, paneIndex)`; custom drawing through `attachPrimitive` and `useMediaCoordinateSpace`.
- Bars are given to the chart in Eastern wall-clock time so day breaks land correctly. Convert at the edge, in `Chart.jsx` only.

## Interface

Plain on purpose: ink on a white or dark grey ground, and each page leads with one figure (`.figure`): the balance, or the open trade's profit. The reasons people come here (what have I got, what can I still lose, buy or sell) are always in view. Everything else sits one click away.

- Green and red mean profit and loss, or buying and selling, and nothing else. Amber, azure and violet are only for what is drawn on a chart: indicator lines, and a faint tint behind each session (`--shade` keeps candles and lines at 3:1 or better over it).
- Grey fill marks what can be typed in, pressed or is picked. No outlines round controls, no boxes round content, no stripes or swatches. Space and alignment do that work.
- To add something, look first for a place that is already closed: `Views` (tabs within a page), `Disclosure` (a row that opens) and `Popover`. A new thing always in view should replace one that is there.
- Tokens are at the top of `src/styles/base.css` with light and dark values. Don't write colours in components. `up` and `down` are for shapes, `up-ink` and `down-ink` for text, `up-fill` and `down-fill` go under white text.
- One typeface, Hanken Grotesk. Use the `num` class wherever figures line up.
- Sentence case, plain words, no all-caps labels, and messages that say what to do next.
- Must work at 360px wide, at twice the text size, by keyboard, and with reduced motion.
- When a button removes itself, send focus somewhere sensible with `catchFocus`.

## Prop account rules (Alpha Futures Zero 50K)

Daily loss $1,000. Max drawdown $2,000, trailing from the highest balance. Target $3,000. Three contracts at most. When funded, no single day may make more than 40% of total profit. `propRules()` scales these for other sizes.

## Yearly upkeep

`src/data/economicCalendar.js` (release dates) and `src/data/exchangeHolidays.js` (CME closures) run through 2027. Add the next year when the BLS, the Fed and CME publish theirs.

## Deploy

Vercel deploys `main` automatically. Needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. `VITE_SUPPORT_EMAIL` is optional.
