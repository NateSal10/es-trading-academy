// Runs a rule set over candles. Decisions use only finished candles: a signal on one candle's close
// is entered at the next candle's open, so nothing here can see ahead.

import { ema, rsi, sma, vwap } from '../indicators'
import { etOffset, etParts, tradingDay } from '../time'
import { isFuture, roundToTick, tickSize } from '../instruments'
import { advance, closeTrade, riskDollars } from '../trading/engine'
import { rulesForSide, toMinutes } from './rules'
import { measure } from './metrics'

const inside = (minutes, start, end) => (start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end)

/**
 * For each candle, the high-low range of the latest finished window, for the rest of that trading
 * day. A window that ends with the session, between 5 and 6 PM, serves the next day instead. A candle
 * inside the window has no range yet.
 */
export function windowRanges(clock, candles, start, end) {
  const from = toMinutes(start)
  const to = toMinutes(end)
  const lastsOvernight = to >= 17 * 60 && to <= 18 * 60
  const ranges = []
  const at = new Array(candles.length).fill(null)
  let current = null
  let finished = null
  // Prices may begin partway through a window. Its true high and low are unknown, so leave it out.
  let partial = candles.length > 0 && clock[0].minutes !== from
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const { minutes, day, local } = clock[i]
    if (!inside(minutes, from, to)) partial = false
    if (partial) continue
    if (inside(minutes, from, to)) {
      const occasion = Math.floor((local - from * 60) / 86400) // which day's window this is, even past midnight
      if (current?.occasion !== occasion) {
        current = { id: ranges.length, occasion, high: c.high, low: c.low, start: c.time, end: c.time }
        ranges.push(current)
      } else {
        current.high = Math.max(current.high, c.high)
        current.low = Math.min(current.low, c.low)
      }
      current.day = day
      finished = null
    } else {
      if (current) {
        finished = current
        if (lastsOvernight) finished.day = day
        current = null
      }
      if (finished?.day === day) { at[i] = finished; finished.end = c.time }
    }
  }
  return { ranges, at }
}

/** Follow each range from breakout to retest. `armed[i]` is the setup still waiting after candle i. */
function breakouts(candles, { at }, symbol) {
  const armed = new Array(candles.length).fill(null)
  let id = null
  let direction = 0
  let done = false
  for (let i = 0; i < candles.length; i++) {
    const range = at[i]
    if (!range) { id = null; continue }
    if (range.id !== id) { id = range.id; direction = 0; done = false }
    const c = candles[i]
    const middle = roundToTick((range.high + range.low) / 2, symbol) // where the order actually rests
    const tradable = middle > range.low && middle < range.high
    if (direction === 1 && c.low <= middle) done = true
    if (direction === -1 && c.high >= middle) done = true
    if (!direction) direction = c.close > range.high ? 1 : c.close < range.low ? -1 : 0
    if (direction && !done && tradable) armed[i] = { range, middle, side: direction === 1 ? 'LONG' : 'SHORT' }
  }
  return armed
}

/** Turn conditions into functions of a candle index. */
function compile(conditions, candles, clock, symbol) {
  const closes = candles.map((c) => c.close)
  const cache = {}
  const once = (key, make) => (cache[key] ??= make())

  return conditions.map((c) => {
    switch (c.type) {
      case 'ma_cross': {
        const line = once(`${c.ma}${c.period}`, () => (c.ma === 'SMA' ? sma : ema)(closes, c.period))
        const up = c.direction === 'above'
        return { join: c.join, test: (i) => i > 0 && line[i - 1] != null && (up
          ? closes[i - 1] <= line[i - 1] && closes[i] > line[i]
          : closes[i - 1] >= line[i - 1] && closes[i] < line[i]) }
      }
      case 'vwap': {
        const line = once('vwap', () => vwap(candles, { futures: isFuture(symbol) }))
        // VWAP starts again each session, and starting again isn't a cross.
        const continues = (i) => i > 0 && clock[i].day === clock[i - 1].day
        const tests = {
          above: (i) => closes[i] > line[i],
          below: (i) => closes[i] < line[i],
          crosses_above: (i) => continues(i) && closes[i - 1] <= line[i - 1] && closes[i] > line[i],
          crosses_below: (i) => continues(i) && closes[i - 1] >= line[i - 1] && closes[i] < line[i],
        }
        return { join: c.join, test: tests[c.operator] }
      }
      case 'rsi': {
        const line = once(`rsi${c.period}`, () => rsi(closes, c.period))
        return { join: c.join, test: (i) => line[i] != null && (c.operator === 'below' ? line[i] < c.threshold : line[i] > c.threshold) }
      }
      case 'time_window': {
        const from = toMinutes(c.start)
        const to = toMinutes(c.end)
        // Judged on the candle we would be entering during, not the one that gave the signal.
        return { join: c.join, test: (i) => i + 1 < candles.length && inside(clock[i + 1].minutes, from, to) }
      }
      case 'range_time': {
        const { at } = once(`range${c.start}${c.end}`, () => windowRanges(clock, candles, c.start, c.end))
        return { join: c.join, test: (i) => at[i] != null && closes[i] >= at[i].low && closes[i] <= at[i].high }
      }
      case 'range_price':
        return { join: c.join, test: (i) => closes[i] >= c.low && closes[i] <= c.high }
      case 'break_retest': {
        const windows = once(`range${c.start}${c.end}`, () => windowRanges(clock, candles, c.start, c.end))
        return { join: c.join, setup: once(`break${c.start}${c.end}`, () => breakouts(candles, windows, symbol)), reward: c.reward }
      }
      default:
        throw new Error(`Unknown rule: ${c.type}`)
    }
  })
}

/** Rules read left to right: each one joins everything before it with "and" or "or". */
const combine = (compiled, value) =>
  compiled.reduce((sofar, c, k) => {
    if (k === 0) return value(c)
    return c.join === 'OR' ? sofar || value(c) : sofar && value(c)
  }, false)

/** What the rules want to do after candle i closes, for one side. */
function decide(compiled, side, i) {
  if (combine(compiled, (c) => (c.test ? c.test(i) : false))) return { kind: 'market', side }
  for (const c of compiled) {
    const setup = c.setup?.[i]
    if (setup?.side !== side) continue
    if (combine(compiled, (other) => (other === c ? true : other.test ? other.test(i) : false))) {
      return { kind: 'retest', side, setup, reward: c.reward }
    }
  }
  return null
}

export function runBacktest(candles, rules) {
  const clock = candles.map((c) => ({ minutes: etParts(c.time).minutes, day: tradingDay(c.time), local: c.time + etOffset(c.time) }))
  const sides = rules.direction === 'BOTH' ? ['LONG', 'SHORT'] : [rules.direction]
  const compiled = sides.map((side) => ({ side, rules: compile(rulesForSide(rules, side), candles, clock, rules.symbol) }))

  const trades = []
  const equity = []
  let balance = rules.startingBalance
  let order = null
  let openedAt = 0

  const base = { symbol: rules.symbol, contracts: rules.contracts, trail: null, trigger: null, mode: 'backtest' }

  const book = (trade, i) => {
    const pnl = Math.round((trade.pnl - rules.commission * rules.contracts) * 100) / 100
    const risk = riskDollars(trade)
    trades.push({ ...trade, number: trades.length + 1, gross: trade.pnl, pnl, r: risk > 0 ? Math.round((pnl / risk) * 100) / 100 : 0, bars: i - openedAt + 1, entryIndex: openedAt, exitIndex: i })
    balance = Math.round((balance + pnl) * 100) / 100
    order = null
  }

  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i]

    if (!order && i > 0 && balance > 0) {
      const plans = compiled.map((c) => decide(c.rules, c.side, i - 1)).filter(Boolean)
      // Both sides at once means the rules contradict each other, so stay out.
      const plan = plans.length === 1 ? plans[0] : null
      if (plan?.kind === 'market') {
        const d = plan.side === 'LONG' ? 1 : -1
        order = {
          ...base, type: 'market', side: plan.side, status: 'open', filledAt: bar.time, entry: bar.open,
          sl: roundToTick(bar.open - rules.stop * d, rules.symbol),
          tp: roundToTick(bar.open + rules.target * d, rules.symbol),
        }
        order.initialSl = order.sl
        openedAt = i
      } else if (plan?.kind === 'retest') {
        const { range, middle } = plan.setup
        const d = plan.side === 'LONG' ? 1 : -1
        const entry = middle
        const sl = d === 1 ? range.low : range.high
        const limit = {
          ...base, type: 'limit', side: plan.side, status: 'working', entry, sl,
          tp: roundToTick(entry + Math.max(tickSize(rules.symbol), roundToTick(Math.abs(entry - sl) * plan.reward, rules.symbol)) * d, rules.symbol),
        }
        const { order: next, trade } = advance(limit, bar)
        openedAt = i
        if (trade) book(trade, i)
        else order = next.status === 'open' ? next : null // not reached: decide again after this candle
        equity.push({ time: bar.time, balance })
        continue
      }
    }

    if (order) {
      const { order: next, trade } = advance(order, bar)
      if (trade) book(trade, i)
      else order = next
    }
    equity.push({ time: bar.time, balance })
  }

  if (order) {
    const last = candles.length - 1
    book(closeTrade(order, candles[last].close, 'end', candles[last].time), last)
    equity[last].balance = balance
  }

  return {
    rules, candles, trades, equity,
    broke: balance <= 0 ? trades.at(-1).closedAt : null, // the money ran out, and the test stopped there
    ranges: rangesFor(rules, candles, clock),
    metrics: measure(trades, equity, clock, rules.startingBalance),
  }
}

/** Time ranges the rules refer to, for drawing on the chart. */
function rangesFor(rules, candles, clock) {
  const seen = new Set()
  return rules.conditions.flatMap((c) => {
    if (c.type === 'range_price') {
      return candles.length ? [{ top: c.high, bottom: c.low, start: candles[0].time, end: candles[candles.length - 1].time }] : []
    }
    if (c.type !== 'range_time' && c.type !== 'break_retest') return []
    const key = c.start + c.end
    if (seen.has(key)) return []
    seen.add(key)
    return windowRanges(clock, candles, c.start, c.end).ranges
      .map((r) => ({ top: r.high, bottom: r.low, start: r.start, end: r.end }))
  })
}
