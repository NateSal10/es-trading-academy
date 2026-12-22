import { tradingDay, etParts } from './time'

export function ema(values, period) {
  const out = new Array(values.length).fill(null)
  if (values.length < period) return out
  const k = 2 / (period + 1)
  let value = 0
  for (let i = 0; i < period; i++) value += values[i]
  value /= period
  out[period - 1] = value
  for (let i = period; i < values.length; i++) {
    value = values[i] * k + value * (1 - k)
    out[i] = value
  }
  return out
}

export function sma(values, period) {
  const out = new Array(values.length).fill(null)
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= period) sum -= values[i - period]
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

/** Wilder's RSI, null until there is enough history. */
export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null)
  if (values.length <= period) return out
  let gain = 0
  let loss = 0
  const read = () => {
    if (loss === 0) return gain === 0 ? 50 : 100
    return 100 - 100 / (1 + gain / loss)
  }
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1]
    if (d > 0) gain += d
    else loss -= d
  }
  gain /= period
  loss /= period
  out[period] = read()
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1]
    gain = (gain * (period - 1) + Math.max(0, d)) / period
    loss = (loss * (period - 1) + Math.max(0, -d)) / period
    out[i] = read()
  }
  return out
}

/** VWAP that restarts every session: 6 PM ET for futures, each calendar day for stocks. */
export function vwap(candles, { futures = true } = {}) {
  let key = null
  let pv = 0
  let volume = 0
  return candles.map((c) => {
    const day = futures ? tradingDay(c.time) : etParts(c.time).date
    if (day !== key) {
      key = day
      pv = 0
      volume = 0
    }
    const v = c.volume > 0 ? c.volume : 1
    pv += ((c.high + c.low + c.close) / 3) * v
    volume += v
    return pv / volume
  })
}
