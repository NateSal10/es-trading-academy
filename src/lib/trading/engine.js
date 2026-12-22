// The practice order engine. Pure functions, no React and no store, so every rule here can be
// tested on its own.
//
// An order is `working` (waiting to fill) or `open` (filled). `advance` plays one bar against it
// and returns the next state, plus a finished trade once a stop or target is hit.
//
// When a bar can't tell us which came first, the engine assumes the outcome that is worse for the
// trader. Gaps fill at the bar's open rather than at the order price.

import { pointValue, roundToTick } from '../instruments'
import { newId } from '../id'

const dir = (side) => (side === 'LONG' ? 1 : -1)
const round = (n) => Math.round(n * 100) / 100

export const ORDER_TYPES = {
  market:     { label: 'Market',     hint: 'Fills now at the last price.' },
  limit:      { label: 'Limit',      hint: 'Waits for a better price than the market is offering.' },
  stop:       { label: 'Stop',       hint: 'Enters once price breaks through your level.' },
  stop_limit: { label: 'Stop limit', hint: 'Price breaks your trigger first, then fills at your limit.' },
}

export function profit(order, exit) {
  return round((exit - order.entry) * dir(order.side) * pointValue(order.symbol) * order.contracts)
}

export function riskDollars(order) {
  return round(Math.abs(order.entry - (order.initialSl ?? order.sl)) * pointValue(order.symbol) * order.contracts)
}

export function rFor(order, exit) {
  const risk = Math.abs(order.entry - (order.initialSl ?? order.sl))
  return risk > 0 ? Math.round((((exit - order.entry) * dir(order.side)) / risk) * 100) / 100 : 0
}

/** First thing wrong with an order, in words the ticket can show, or null when it is good to send. */
export function validateOrder(order, last) {
  const { side, type, entry, trigger, sl, tp, contracts, trail } = order
  const long = side === 'LONG'
  const d = dir(side)
  if (last == null || !Number.isFinite(last)) return 'Waiting for a price.'
  if (!Number.isInteger(contracts) || contracts < 1) return 'Enter a whole number of contracts.'
  if (type !== 'market' && !(entry > 0)) return 'Enter a price for the order.'
  if (type === 'stop' && (entry - last) * d <= 0) {
    return long ? 'A buy stop has to be above the current price.' : 'A sell stop has to be below the current price.'
  }
  if (type === 'stop_limit') {
    if (!(trigger > 0)) return 'Enter a trigger price.'
    if ((trigger - last) * d <= 0) {
      return long ? 'The trigger has to be above the current price.' : 'The trigger has to be below the current price.'
    }
  }
  if (!Number.isFinite(sl) || sl <= 0) return 'Enter a stop loss.'
  if (!Number.isFinite(tp) || tp <= 0) return 'Enter a target.'
  if ((entry - sl) * d <= 0) return long ? 'The stop loss has to be below your entry.' : 'The stop loss has to be above your entry.'
  if ((tp - entry) * d <= 0) return long ? 'The target has to be above your entry.' : 'The target has to be below your entry.'
  if (trail != null && !(trail > 0)) return 'Enter how many points the stop should trail by.'
  return null
}

/** Check a new stop or target on a position that is already open. */
export function validateExits(order, patch, last) {
  const d = dir(order.side)
  const long = order.side === 'LONG'
  const { sl, tp } = { ...order, ...patch }
  if (!(sl > 0) || !(tp > 0)) return 'Enter a price.'
  const reference = order.status === 'open' ? last : order.entry
  const against = order.status === 'open' ? 'the current price' : 'your entry'
  if ('sl' in patch && (reference - sl) * d <= 0) return `The stop has to stay ${long ? 'below' : 'above'} ${against}.`
  if ('tp' in patch && (tp - reference) * d <= 0) return `The target has to stay ${long ? 'above' : 'below'} ${against}.`
  return null
}

function open(order, price, time) {
  const entry = roundToTick(price, order.symbol)
  return { ...order, status: 'open', entry, filledAt: time, initialSl: order.sl }
}

/**
 * Send an order. Market orders, and limits already better than the market, fill straight away at
 * `last`. Everything else goes to work.
 */
export function placeOrder(order, last, time) {
  const placed = { ...order, id: order.id ?? newId(), status: 'working', triggered: false, placedAt: time }
  if (order.type === 'market') {
    // The ticket's stop and target are distances, so carry them over to wherever we actually fill.
    const shift = last - order.entry
    return open({
      ...placed,
      sl: roundToTick(order.sl + shift, order.symbol),
      tp: roundToTick(order.tp + shift, order.symbol),
    }, last, time)
  }
  if (order.type === 'limit' && (order.entry - last) * dir(order.side) >= 0) return open(placed, last, time)
  return placed
}

/**
 * Try to fill a working order on `bar`. Returns the order, plus the part of the bar we know for
 * certain happened after the fill, which is all a same-bar stop or target may be judged on.
 */
function tryFill(order, bar) {
  const d = dir(order.side)
  const long = d === 1
  // Everything below is written for longs. For shorts, compare in the mirrored direction.
  const reached = (level) => (long ? bar.high >= level : bar.low <= level)
  const pulledTo = (level) => (long ? bar.low <= level : bar.high >= level)
  const beyond = (a, b) => (a - b) * d >= 0
  const spanOf = (...points) => ({ open: points[0], high: Math.max(...points), low: Math.min(...points), close: bar.close, time: bar.time })
  const extreme = long ? bar.high : bar.low  // furthest the bar went our way
  const adverse = long ? bar.low : bar.high  // furthest it went against us

  const limitFill = (o) => {
    if (beyond(o.entry, bar.open)) return { order: open(o, bar.open, bar.time), rest: { ...bar } }
    // Price came down to the limit from above, so the bar's low is after the fill and its high may not be.
    if (pulledTo(o.entry)) return { order: open(o, o.entry, bar.time), rest: spanOf(o.entry, adverse, bar.close) }
    return { order: o }
  }

  if (order.type === 'limit') return limitFill(order)

  if (order.type === 'stop') {
    if (beyond(bar.open, order.entry)) return { order: open(order, bar.open, bar.time), rest: { ...bar } }
    if (reached(order.entry)) return { order: open(order, order.entry, bar.time), rest: spanOf(order.entry, extreme, bar.close) }
    return { order }
  }

  // Stop limit
  if (order.triggered) return limitFill(order)
  const gapped = beyond(bar.open, order.trigger)
  if (!gapped && !reached(order.trigger)) return { order }
  const triggered = { ...order, triggered: true }
  if (gapped) return limitFill(triggered)
  if (beyond(order.entry, order.trigger)) {
    // The limit is at or through the trigger, so it is marketable the moment the trigger trades.
    return { order: open(triggered, order.trigger, bar.time), rest: spanOf(order.trigger, extreme, bar.close) }
  }
  // The limit sits back behind the trigger. We only know price returned to it if the bar closed there.
  if (beyond(order.entry, bar.close)) {
    return { order: open(triggered, order.entry, bar.time), rest: spanOf(order.entry, bar.close) }
  }
  return { order: triggered }
}

function findExit(order, bar) {
  const d = dir(order.side)
  const { sl, tp } = order
  const adverse = d === 1 ? bar.low : bar.high
  const favorable = d === 1 ? bar.high : bar.low
  const stopReason = order.trailed ? 'trail' : 'stop'
  if ((bar.open - sl) * d <= 0) return { exit: bar.open, reason: stopReason }
  if ((bar.open - tp) * d >= 0) return { exit: bar.open, reason: 'target' }
  if ((adverse - sl) * d <= 0) return { exit: sl, reason: stopReason }
  if ((favorable - tp) * d >= 0) return { exit: tp, reason: 'target' }
  return null
}

function trailStop(order, bar) {
  if (!order.trail) return order
  const d = dir(order.side)
  const best = d === 1 ? bar.high : bar.low
  const next = roundToTick(best - order.trail * d, order.symbol)
  return (next - order.sl) * d > 0 ? { ...order, sl: next, trailed: true } : order
}

/** Close an open position at `exit` and describe what happened. */
export function closeTrade(order, exit, reason, time) {
  const at = roundToTick(exit, order.symbol)
  return {
    id: newId(),
    symbol: order.symbol,
    side: order.side,
    type: order.type,
    contracts: order.contracts,
    entry: order.entry,
    exit: at,
    sl: order.initialSl ?? order.sl,
    tp: order.tp,
    pnl: profit(order, at),
    r: rFor(order, at),
    reason,
    mode: order.mode,
    accountId: order.accountId,
    openedAt: order.filledAt,
    closedAt: time,
    // Live trades belong to the day the market says; replay trades to the day you practised them.
    date: new Date(order.mode === 'live' ? time * 1000 : Date.now()).toISOString(),
  }
}

/** Play one bar against an order. */
export function advance(order, bar) {
  let current = order
  let span = bar
  if (current.status === 'working') {
    const result = tryFill(current, bar)
    current = result.order
    if (current.status !== 'open') return { order: current, trade: null }
    span = result.rest
    // A gap can fill us past our own stop or target; the checks below then exit at the same price.
  }
  const hit = findExit(current, span)
  if (hit) return { order: null, trade: closeTrade(current, hit.exit, hit.reason, bar.time) }

  const trailed = trailStop(current, span)
  if (trailed !== current && (span.close - trailed.sl) * dir(trailed.side) <= 0) {
    // The stop ratcheted up during this bar and price finished back through it.
    return { order: null, trade: closeTrade(trailed, trailed.sl, 'trail', bar.time) }
  }
  return { order: trailed, trade: null }
}

/** Play bars in order, stopping at the one that ends the trade. */
export function advanceAll(order, bars) {
  let current = order
  for (let i = 0; i < bars.length; i++) {
    const { order: next, trade } = advance(current, bars[i])
    if (trade) return { order: null, trade, used: i + 1 }
    current = next
  }
  return { order: current, trade: null, used: bars.length }
}

// ── Live data ────────────────────────────────────────────────────────────────
// A live bar keeps changing while we watch it. The cursor remembers how much of it we have already
// played, so an order is only ever judged on prices that traded after it was placed.

export const cursorAt = (bar) => (bar ? { time: bar.time, high: bar.high, low: bar.low, close: bar.close } : null)

export function barsSince(cursor, bars) {
  if (!cursor) return []
  const out = []
  for (const bar of bars) {
    if (bar.time < cursor.time) continue
    if (bar.time > cursor.time) {
      out.push(bar)
      continue
    }
    const moved = bar.high > cursor.high || bar.low < cursor.low || bar.close !== cursor.close
    if (!moved) continue
    out.push({
      time: bar.time,
      open: cursor.close,
      high: bar.high > cursor.high ? bar.high : Math.max(cursor.close, bar.close),
      low: bar.low < cursor.low ? bar.low : Math.min(cursor.close, bar.close),
      close: bar.close,
    })
  }
  return out
}
