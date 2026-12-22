import { useEffect, useMemo, useRef, useState } from 'react'
import '../../styles/practice.css'
import '../../styles/dashboard.css'
import '../../styles/backtest.css'
import useStore from '../../store'
import { useFeed, useRetry } from '../../lib/feed/feed'
import { aggregate, TIMEFRAMES } from '../../lib/feed/candles'
import { FUTURES, shortSymbol } from '../../lib/instruments'
import { checkRules, restoreRules, tidyPoints } from '../../lib/backtest/rules'
import { runBacktest } from '../../lib/backtest/run'
import { duration, money, percent, plural, price, rMultiple, signed, signedMoney, tone } from '../../lib/format'
import { catchFocus, NARROW, reveal } from '../../lib/hooks'
import { formatDay } from '../../lib/time'
import Chart from '../chart/Chart'
import LinePlot from '../ui/LinePlot'
import { Segmented, Select } from '../ui/fields'
import RuleBuilder from './RuleBuilder'
import Trades from './Trades'

const SYMBOLS = Object.entries(FUTURES).map(([value, f]) => ({ value, label: f.root }))
const FRAMES = ['1m', '5m', '15m', '30m', '1h'].map((t) => ({ value: t, label: t }))

// Kept while the same person looks at another tab.
let lastRun = null
const myLastRun = () => (lastRun?.user === useStore.getState().user ? lastRun : null)
const withoutIds = (rules) => JSON.stringify(rules, (key, value) => (key === 'id' ? undefined : value))

export default function BacktestPage() {
  const saved = useStore((s) => s.rules)
  const [rules, setRules] = useState(() => restoreRules(saved))
  const [result, setResult] = useState(myLastRun)
  const results = useRef(null)
  const { seconds } = TIMEFRAMES[rules.timeframe]
  const feed = useFeed(rules.symbol, rules.timeframe)
  const retry = useRetry(rules.symbol, rules.timeframe)
  const problems = checkRules(rules, seconds)
  const loaded = feed.status === 'ready'
  const wrong = rules.conditions.flatMap((c, i) => (problems.conditions[c.id] ? [i + 1] : []))
  const broken = rules.conditions.length === 1 ? 'The rule above needs fixing first.' : `Rule ${wrong[0]} needs fixing first.`

  const change = (next) => {
    setRules(next)
    useStore.getState().setRules(next)
  }

  const run = () => {
    lastRun = { ...runBacktest(feed.candles, rules), source: feed.source, user: useStore.getState().user }
    setResult(lastRun)
    if (window.matchMedia(NARROW).matches) requestAnimationFrame(() => reveal(results.current, 'start'))
  }
  const stale = result && withoutIds(result.rules) !== withoutIds(rules)

  return (
    <main className="page backtest">
      <form className="rules-panel" aria-label="Rules" onSubmit={(e) => { e.preventDefault(); if (problems.ok && loaded) run() }}>
        <div>
          <h1>Backtest</h1>
          <p className="quiet">See how a set of entry rules would have done on recent prices.</p>
        </div>
        <section className="rule-section">
          <h2>Market</h2>
          <Segmented label="Symbol" value={rules.symbol} onChange={(symbol) => change({ ...rules, symbol, ...(isBig(symbol) !== isBig(rules.symbol) && scaled(rules, symbol)) })} options={SYMBOLS} />
          <Segmented label="Candle size" value={rules.timeframe} onChange={(timeframe) => change({ ...rules, timeframe })} options={FRAMES} />
        </section>
        <RuleBuilder rules={rules} problems={problems} onChange={change} />
        <div className="rules-run">
          {problems.form
            ? <p className="error" role="alert">{problems.form}</p>
            : !problems.ok && <p className="error">{broken}</p>}
          <button className="btn btn-primary btn-wide" disabled={!problems.ok || !loaded}>{loaded || feed.status === 'error' ? 'Run backtest' : 'Loading prices…'}</button>
        </div>
      </form>

      <div className="results" ref={results}>
        <p className="sr-only" role="status">{result && !stale && `Backtest finished: ${signedMoney(result.metrics.net)} from ${plural(result.metrics.trades, 'trade')}.`}</p>
        {feed.status === 'error' && <div className="notice"><p>Prices couldn’t be loaded.</p><button type="button" className="btn btn-small" onClick={retry}>Try again</button></div>}
        {stale && <div className="notice"><p>You’ve changed the rules since this run. Run it again to update the results.</p></div>}
        {result
          ? <Results key={result.equity.length + result.trades.length + result.metrics.net} result={result} />
          : <Before feed={feed} rules={rules} seconds={seconds} />}
      </div>
    </main>
  )
}

const isBig = (symbol) => FUTURES[symbol].stop === 80
/** Nasdaq moves about four times as many points as the S&P, so keep the stop and target comparable. */
const scaled = (rules, symbol) => {
  const k = isBig(symbol) ? 4 : 0.25
  return { stop: tidyPoints(rules.stop * k, symbol), target: tidyPoints(rules.target * k, symbol) }
}

const spanOf = (candles) => (candles.length ? `${formatDay(candles[0].time)} to ${formatDay(candles.at(-1).time)}` : '')

function Before({ feed, rules, seconds }) {
  return (
    <section className="block">
      <div className="block-head">
        <h2>{shortSymbol(rules.symbol)}, {rules.timeframe} candles</h2>
        {feed.source === 'sim' && <span className="tag">Simulated prices</span>}
        <span className="quiet small num">{spanOf(feed.candles)}</span>
      </div>
      <div className="backtest-chart"><Chart candles={feed.candles} seconds={seconds} viewKey={rules.symbol + rules.timeframe} overlay={!feed.candles.length && <div className="chart-state"><p>{feed.status === 'error' ? 'No prices' : 'Loading prices…'}</p></div>} /></div>
      <p className="quiet">Set your rules, then run the backtest. Entries, exits and results appear here.</p>
    </section>
  )
}

function Results({ result }) {
  const { metrics: m, rules, candles, trades, equity } = result
  const { seconds } = TIMEFRAMES[rules.timeframe]
  const [view, setView] = useState(rules.timeframe)
  const [selected, setSelected] = useState(null)
  const chart = useRef(null)
  const viewSeconds = TIMEFRAMES[view].seconds
  const shown = useMemo(() => (viewSeconds === seconds ? candles : aggregate(candles, viewSeconds)), [candles, viewSeconds, seconds])
  const bigger = Object.keys(TIMEFRAMES).filter((t) => TIMEFRAMES[t].seconds >= seconds && TIMEFRAMES[t].seconds <= 14400)

  const markers = useMemo(() => {
    const place = (time) => shown.findLast((c) => c.time <= time)?.time ?? time
    const picked = trades.find((t) => t.number === selected)
    const seen = new Set() // one mark of each kind per candle, however many trades it holds
    return (picked ? [picked] : trades).flatMap((t) => {
      const long = t.side === 'LONG'
      return [
        { time: place(t.openedAt), position: long ? 'belowBar' : 'aboveBar', shape: long ? 'arrowUp' : 'arrowDown', color: long ? 'blue' : 'red', text: picked ? `${long ? 'Buy' : 'Sell'} ${price(t.entry)}` : '' },
        { time: place(t.closedAt), position: long ? 'aboveBar' : 'belowBar', shape: 'square', color: 'ink2', size: 0.6, text: picked ? `Out ${price(t.exit)}` : '' },
      ]
    }).filter((m) => { const key = `${m.time}${m.position}${m.shape}`; return !seen.has(key) && seen.add(key) }).sort((a, b) => a.time - b.time)
  }, [trades, shown, selected])
  const focus = useMemo(() => {
    const t = trades.find((x) => x.number === selected)
    return t ? { start: t.openedAt, end: t.closedAt } : null
  }, [trades, selected])
  const zones = useMemo(() => ({ boxes: result.ranges.map((r) => ({ ...r, outline: true })) }), [result])
  const points = useMemo(() => [
    { x: 0, value: rules.startingBalance, title: 'Start' },
    ...trades.map((t) => ({ x: t.exitIndex + 1, value: equity[t.exitIndex].balance, title: `Trade ${t.number}, ${signedMoney(t.pnl)}`, number: t.number })),
    { x: candles.length, value: equity.at(-1)?.balance ?? rules.startingBalance, title: 'End' },
  ], [trades, equity, candles, rules])

  const select = (number) => {
    setSelected(number)
    reveal(chart.current)
  }
  // Escape goes back to showing every trade.
  useEffect(() => {
    if (selected == null) return
    const onKey = (e) => { if (e.key === 'Escape') setSelected(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  return (
    <>
      <section className="verdict" aria-label="Result">
        <p className={`big num ${tone(m.net)}`} data-testid="backtest-net">{signedMoney(m.net)}</p>
        <p>
          {m.trades
            ? <>{plural(m.trades, 'trade')} in {plural(m.days, 'trading day')}, {spanOf(candles)}.{m.trades < 30 && ' That’s too few to tell skill from luck.'}</>
            : <>These rules never triggered in {plural(m.days, 'trading day')}, {spanOf(candles)}. {rules.conditions.some((c) => c.period >= candles.length) ? `There are only ${candles.length} candles here, fewer than your average needs. Use a shorter period or smaller candles.` : 'Try loosening one.'}</>}
          {result.broke && <> <b>The balance ran out on {formatDay(result.broke)}, so the test stopped there.</b></>}
          {result.source === 'sim' && <> <b>These were simulated prices, so the result says nothing about the real market.</b></>}
        </p>
      </section>

      {m.trades > 0 && (
        <div className="metrics num">
          {[
            ['Does it pay?', [
              ['Win rate', percent(m.winRate)],
              ['Profit factor', m.profitFactor === Infinity ? 'No losses' : m.profitFactor?.toFixed(2) ?? '–'],
              ['Average trade', signedMoney(m.expectancy)],
              ['Average R', rMultiple(m.averageR)],
            ]],
            ['What a trade looks like', [
              ['Average win', signedMoney(m.averageWin)],
              ['Average loss', signedMoney(m.averageLoss)],
              ['Time in a trade', duration((m.averageBars * seconds) / 60)],
            ]],
            ['Could you sit through it?', [
              ['Largest drawdown', `${money(m.maxDrawdown)} (${percent(m.maxDrawdownPct, 1)})`],
              ['Longest losing run', plural(m.lossStreak, 'trade')],
              ['Sharpe ratio', signed(m.sharpe)],
            ]],
          ].map(([title, rows]) => (
            <section key={title}>
              <h2>{title}</h2>
              <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            </section>
          ))}
        </div>
      )}

      <section className="block" ref={chart}>
        <div className="block-head">
          <h2>{shortSymbol(rules.symbol)}{selected ? `, trade ${selected}` : ''}</h2>
          {selected && <button type="button" className="btn btn-small" onClick={() => { setSelected(null); catchFocus(() => document.querySelector('.view-as select')) }}>Show all trades</button>}
          <div className="view-as"><Select label="Show candles as" hideLabel value={view} onChange={setView} options={bigger.map((t) => ({ value: t, label: `${t} candles` }))} /></div>
        </div>
        <div className="backtest-chart"><Chart candles={shown} seconds={viewSeconds} viewKey={view} markers={markers} focus={focus} zones={zones} /></div>
      </section>

      {m.trades > 0 && (
        <section className="block">
          <div className="block-head"><h2>Balance</h2></div>
          <LinePlot points={points} start={rules.startingBalance} step label={`Balance over the test, ending at ${money(points.at(-1).value)}`} onPick={(p) => p.number && select(p.number)} />
        </section>
      )}
      {m.trades > 0 && <Trades result={result} seconds={seconds} selected={selected} onSelect={(t) => select(t.number)} />}
      <p className="small quiet">Entries happen at the open after a signal. If one candle touches both the stop and the target, the stop counts. Slippage isn’t included. R is profit after fees, divided by what the stop put at risk.</p>
    </>
  )
}

