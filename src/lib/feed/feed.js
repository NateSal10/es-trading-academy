// One shared price feed per symbol and timeframe. Components subscribe; the feed loads once, polls
// while anyone is listening, and stops when nobody is. The chart, the ticket, the open position and
// the watchlist all read from here, so they always agree on the price.

import { useCallback, useSyncExternalStore } from 'react'
import { isFuture } from '../instruments'
import { simCandles } from '../../data/simData'
import { aggregate, mergeCandles, parseYahoo, quoteFromYahoo, TIMEFRAMES } from './candles'
import { frontMonth } from './contract'

const TIMEOUT = 10000
const LOADING = Object.freeze({ status: 'loading', source: null, candles: [], contract: null, updatedAt: null, stale: false })

async function request(ticker, interval, range) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  const extended = isFuture(ticker) || ticker.endsWith('.CME') ? '&includePrePost=true' : ''
  try {
    const r = await fetch(
      `/api/yahoo/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}${extended}`,
      { signal: controller.signal },
    )
    if (r.status === 404 || r.status === 422) return { missing: true }
    if (!r.ok) return null
    return { data: await r.json() }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Once a symbol resolves to a contract, every timeframe uses the same one.
const contracts = new Map()

// While a trade is on, its symbol stays on the contract it was opened in. If that contract can't be
// reached we wait for it: another month trades at a different price.
const pinned = new Set()
export function pinContract(symbol, ticker) {
  pinned.add(symbol)
  contracts.set(symbol, ticker)
}
export const unpinContract = (symbol) => pinned.delete(symbol)

class Feed {
  constructor(symbol, timeframe) {
    this.symbol = symbol
    this.timeframe = timeframe
    this.config = TIMEFRAMES[timeframe]
    this.raw = []
    this.listeners = new Set()
    this.snapshot = LOADING
    this.timer = null
    this.busy = false
    this.tried = 0
  }

  subscribe = (listener) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.start()
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) this.stop()
    }
  }

  getSnapshot = () => this.snapshot

  start() {
    // An outage last time says nothing about now. The first request will tell.
    if (this.snapshot.stale) this.snapshot = { ...this.snapshot, stale: false }
    this.tick()
    this.timer = setInterval(() => this.tick(), this.config.poll)
    document.addEventListener('visibilitychange', this.onVisible)
  }

  stop() {
    clearInterval(this.timer)
    document.removeEventListener('visibilitychange', this.onVisible)
  }

  onVisible = () => { if (!document.hidden) this.tick() }

  publish(patch) {
    this.snapshot = { ...this.snapshot, ...patch }
    this.listeners.forEach((l) => l())
  }

  shape(raw) {
    const { seconds, interval } = this.config
    return interval === '60m' && seconds > 3600 ? aggregate(raw, seconds, isFuture(this.symbol)) : raw
  }

  async tick() {
    if (this.busy) return
    this.busy = true
    try {
      if (this.snapshot.source === 'yahoo') await this.poll()
      else await this.load()
    } finally {
      this.busy = false
    }
  }

  siblings() {
    return [...feeds.values()].filter((f) => f !== this && f.symbol === this.symbol)
  }

  /** Publish simulated prices, but only if a bar has actually changed. */
  simulate() {
    // Never mix the two: if another timeframe has real prices, this one should wait for them.
    if (pinned.has(this.symbol) || this.siblings().some((f) => f.snapshot.source === 'yahoo')) return false
    const candles = simCandles(this.symbol, this.config.seconds)
    if (!candles) return false
    const a = this.snapshot.candles.at(-1)
    const b = candles.at(-1)
    if (this.snapshot.source === 'sim' && a?.time === b.time && a.close === b.close) {
      this.publish({ updatedAt: Date.now() })
      return true
    }
    this.publish({ status: 'ready', source: 'sim', candles, contract: null, updatedAt: Date.now(), stale: false })
    return true
  }

  async load() {
    // While on simulated prices, keep them moving and look for the real ones once a minute.
    if (this.snapshot.source === 'sim' && Date.now() - this.tried < 60000) {
      this.simulate()
      return
    }
    this.tried = Date.now()
    const { interval, range, seconds } = this.config
    const step = interval === '60m' ? 3600 : seconds
    const preferred = contracts.get(this.symbol) ?? frontMonth(this.symbol)
    // Another timeframe may already show this contract, and two months must never share a chart.
    const settled = pinned.has(this.symbol) || this.siblings().some((f) => f.snapshot.source === 'yahoo')
    let missing = false
    for (const ticker of settled ? [preferred] : new Set([preferred, this.symbol])) {
      const response = await request(ticker, interval, range)
      missing = !!response?.missing
      if (!response) break // a failed request says nothing about the contract, so ask for it again later
      const candles = response?.data && parseYahoo(response.data, step, isFuture(this.symbol))
      if (candles?.length > 10) {
        contracts.set(this.symbol, ticker)
        this.raw = candles
        this.publish({ status: 'ready', source: 'yahoo', candles: this.shape(candles), contract: ticker, updatedAt: Date.now(), stale: false })
        for (const f of this.siblings()) {
          if (f.snapshot.source === 'yahoo') continue
          f.tried = 0
          if (f.listeners.size) f.tick()
        }
        return
      }
    }
    if (!this.simulate()) this.publish({ status: 'error', source: null, candles: [], missing })
  }

  async poll() {
    const { interval, range, pollRange, seconds } = this.config
    const step = interval === '60m' ? 3600 : seconds
    const ask = async (span) => {
      const response = await request(this.snapshot.contract, interval, span)
      return response?.data && parseYahoo(response.data, step, isFuture(this.symbol))
    }
    let fresh = await ask(pollRange)
    // After a long sleep the newest bars may not reach back to the ones we have. Fill the hole.
    if (fresh?.length && fresh[0].time > this.raw.at(-1).time + step) fresh = await ask(range)
    if (!fresh?.length) {
      if (!this.snapshot.stale) this.publish({ stale: true })
      return
    }
    const merged = mergeCandles(this.raw, fresh)
    const a = this.raw[this.raw.length - 1]
    const b = merged[merged.length - 1]
    const same = merged.length === this.raw.length && a.time === b.time && a.close === b.close && a.high === b.high && a.low === b.low
    this.raw = merged
    this.publish(same ? { updatedAt: Date.now(), stale: false } : { candles: this.shape(merged), updatedAt: Date.now(), stale: false })
  }
}

const feeds = new Map()

export function getFeed(symbol, timeframe) {
  const key = `${symbol}|${timeframe}`
  if (!feeds.has(key)) feeds.set(key, new Feed(symbol, timeframe))
  return feeds.get(key)
}

const nothing = () => () => {}
const loading = () => LOADING

/** Subscribe a component to a feed. Pass a null symbol to listen to nothing. */
export function useFeed(symbol, timeframe) {
  const feed = symbol ? getFeed(symbol, timeframe) : null
  return useSyncExternalStore(feed ? feed.subscribe : nothing, feed ? feed.getSnapshot : loading)
}

export function useRetry(symbol, timeframe) {
  return useCallback(() => {
    const feed = getFeed(symbol, timeframe)
    feed.tried = 0
    feed.publish({ status: 'loading' })
    feed.tick()
  }, [symbol, timeframe])
}

/** Last price and change on the day for a watchlist row. */
export async function fetchQuote(symbol) {
  const response = await request(contracts.get(symbol) ?? frontMonth(symbol), '1d', '1d')
  const quote = response?.data && quoteFromYahoo(response.data)
  if (quote) return quote
  if (contracts.get(symbol) !== symbol && isFuture(symbol)) {
    const generic = await request(symbol, '1d', '1d')
    const again = generic?.data && quoteFromYahoo(generic.data)
    if (again) return again
  }
  const daily = simCandles(symbol, 86400)
  if (!daily) return null
  const [previous, last] = daily.slice(-2)
  const change = last.close - previous.close
  return { price: last.close, change, changePct: (change / previous.close) * 100, sim: true }
}
