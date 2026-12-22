import { addDays, barDay, etParts, etToUnix, SESSION_START } from '../time'

// `interval` is what we ask Yahoo for; `seconds` is the size of the candle we draw.
export const TIMEFRAMES = {
  '1m':  { seconds: 60,    interval: '1m',  range: '5d',  poll: 10000, pollRange: '1d' },
  '5m':  { seconds: 300,   interval: '5m',  range: '1mo', poll: 15000, pollRange: '1d' },
  '15m': { seconds: 900,   interval: '15m', range: '1mo', poll: 30000, pollRange: '1d' },
  '30m': { seconds: 1800,  interval: '30m', range: '1mo', poll: 60000, pollRange: '5d' },
  '1h':  { seconds: 3600,  interval: '60m', range: '3mo', poll: 60000, pollRange: '5d' },
  '4h':  { seconds: 14400, interval: '60m', range: '6mo', poll: 60000, pollRange: '5d' },
  '1D':  { seconds: 86400, interval: '1d',  range: '2y',  poll: 60000, pollRange: '5d' },
}

export const TIMEFRAME_KEYS = Object.keys(TIMEFRAMES)

/** Start time of the candle holding `ts`. Hours run from 6 PM ET for futures and 9:30 AM for stocks. */
export function candleStart(ts, seconds, futures) {
  if (seconds <= 1800) return Math.floor(ts / seconds) * seconds
  const { date, minutes } = etParts(ts)
  const anchor = futures ? SESSION_START : 9 * 60 + 30
  const size = seconds / 60
  const since = minutes - anchor
  const block = Math.floor(since / size) * size
  const start = anchor + block
  return start < 0 ? etToUnix(addDays(date, -1), start + 1440) : etToUnix(date, start)
}

/** Combine small candles into bigger ones by clock time, so a missing bar never shifts the rest. */
export function aggregate(candles, seconds, futures = true) {
  const out = []
  let key = null
  for (const c of candles) {
    const start = candleStart(c.time, seconds, futures)
    if (start !== key) {
      key = start
      out.push({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 })
    } else {
      const bar = out[out.length - 1]
      bar.high = Math.max(bar.high, c.high)
      bar.low = Math.min(bar.low, c.low)
      bar.close = c.close
      bar.volume += c.volume || 0
    }
  }
  return out
}

/** Lay fresh candles over what we have. Fresh wins wherever the two overlap. */
export function mergeCandles(existing, fresh) {
  if (!fresh.length) return existing
  if (!existing.length) return fresh
  const from = fresh[0].time
  let cut = existing.length
  while (cut > 0 && existing[cut - 1].time >= from) cut--
  return [...existing.slice(0, cut), ...fresh]
}

// Yahoo sends stock prices as 32-bit floats, so 341.56 arrives as 341.55999755859375.
const clean = (p) => (p == null ? null : +p.toFixed(Math.abs(p) < 1 ? 4 : 2))

/** Read Yahoo's chart payload into clean ascending candles, or null if there is nothing usable. */
export function parseYahoo(data, seconds, futures = true) {
  const result = data?.chart?.result?.[0]
  const quote = result?.indicators?.quote?.[0]
  if (!Array.isArray(result?.timestamp) || !quote) return null
  const rows = []
  result.timestamp.forEach((time, i) => {
    const [open, high, low, close] = ['open', 'high', 'low', 'close'].map((k) => clean(quote[k]?.[i]))
    if (open == null || high == null || low == null || close == null) return
    rows.push({ time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, volume: quote.volume?.[i] || 0 })
  })
  rows.sort((a, b) => a.time - b.time)
  // Yahoo stamps the newest bar with the last trade time instead of the bar's start. Snap it back,
  // or every poll would add another partial candle.
  const out = []
  for (const row of rows) {
    const time = seconds < 86400 ? candleStart(row.time, seconds, futures) : etToUnix(barDay(row.time))
    const last = out[out.length - 1]
    const sameBar = last && time <= last.time
    if (sameBar) {
      last.high = Math.max(last.high, row.high)
      last.low = Math.min(last.low, row.low)
      last.close = row.close
      last.volume = Math.max(last.volume, row.volume)
    } else out.push({ ...row, time })
  }
  return out
}

export function quoteFromYahoo(data) {
  const meta = data?.chart?.result?.[0]?.meta
  const last = meta?.regularMarketPrice
  const previous = meta?.chartPreviousClose ?? meta?.previousClose
  if (last == null) return null
  return { price: last, change: previous ? last - previous : null, changePct: previous ? ((last - previous) / previous) * 100 : null }
}
