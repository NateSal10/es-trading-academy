// Stand-in futures prices for when market data can't be reached. Fully determined by symbol and
// time: every timeframe shows the same market, a reload doesn't change it, and new bars keep
// arriving while the real session would be open.

import { FUTURES } from '../lib/instruments'
import { aggregate } from '../lib/feed/candles'
import { addDays, etToUnix, SESSION_START, tradingDay, weekdayOf } from '../lib/time'

const MINUTES = 23 * 60 // 6 PM to 5 PM the next day

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

function rng(seed) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())

/** Where a trading day opens: slow waves around a base price plus a little daily noise. */
function dayOpen(root, base, day) {
  const n = Date.parse(`${day}T00:00:00Z`) / 86400000
  const phase = (hash(root.replace(/^M/, '')) % 1000) / 159
  const wave = Math.sin(n / 11 + phase) * 0.012 + Math.sin(n / 37 + phase * 2) * 0.03 + Math.sin(n / 4.3 + phase) * 0.004
  return base * (1 + wave)
}

// Volatility through the session: quiet overnight, lively at the New York open.
function activity(minute) {
  const m = (minute + SESSION_START) % 1440
  if (m >= 570 && m < 630) return 2.4
  if (m >= 630 && m < 720) return 1.5
  if (m >= 720 && m < 840) return 0.9
  if (m >= 840 && m < 960) return 1.4
  if (m >= 180 && m < 570) return 0.8
  return 0.45
}

const cache = new Map()

function simDay(symbol, day) {
  const spec = FUTURES[symbol]
  const root = spec.root.replace(/^M/, '') // micros track their full-size contract
  const key = `${root}:${day}`
  if (cache.has(key)) return cache.get(key)

  let next = addDays(day, 1)
  while (weekdayOf(next) === 0 || weekdayOf(next) === 6) next = addDays(next, 1)
  const from = dayOpen(root, spec.simBase, day)
  const to = dayOpen(root, spec.simBase, next)
  const r = rng(hash(key))
  const unit = spec.simBase * 0.00011

  // Random walk, then bend it so the day ends where the next one opens.
  const walk = [0]
  for (let i = 0; i < MINUTES; i++) walk.push(walk[i] + gauss(r) * unit * activity(i))
  const drift = to - from - walk[MINUTES]
  const at = (i) => from + walk[i] + (drift * i) / MINUTES

  const tick = (p) => Math.round(p / spec.tick) * spec.tick
  const start = etToUnix(addDays(day, -1), SESSION_START)
  const bars = []
  for (let i = 0; i < MINUTES; i++) {
    const open = tick(at(i))
    const close = tick(at(i + 1))
    const wick = unit * activity(i) * 0.9
    bars.push({
      time: start + i * 60,
      open,
      high: tick(Math.max(open, close) + r() * wick),
      low: tick(Math.min(open, close) - r() * wick),
      close,
      volume: Math.round(150 * activity(i) ** 2 * (0.5 + r())),
    })
  }
  cache.set(key, bars)
  return bars
}

const DAYS = { 60: 5, 300: 15, 900: 20, 1800: 20, 3600: 45, 14400: 90, 86400: 260 }

export function simCandles(symbol, seconds, now = Date.now() / 1000) {
  if (!FUTURES[symbol]) return null
  const days = []
  for (let day = tradingDay(now); days.length < (DAYS[seconds] ?? 15); day = addDays(day, -1)) {
    if (weekdayOf(day) !== 0 && weekdayOf(day) !== 6) days.unshift(day)
  }
  if (seconds >= 86400) {
    return days.flatMap((day) => {
      const bars = simDay(symbol, day).filter((b) => b.time <= now)
      if (!bars.length) return []
      return [{
        time: etToUnix(day),
        open: bars[0].open,
        high: Math.max(...bars.map((b) => b.high)),
        low: Math.min(...bars.map((b) => b.low)),
        close: bars[bars.length - 1].close,
        volume: bars.reduce((s, b) => s + b.volume, 0),
      }]
    })
  }
  const minutes = days.flatMap((day) => simDay(symbol, day)).filter((b) => b.time <= now)
  return seconds === 60 ? minutes : aggregate(minutes, seconds)
}
