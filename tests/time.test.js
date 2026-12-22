import { describe, expect, it } from 'vitest'
import { etParts, etToUnix, tradingDay } from '../src/lib/time'
import { marketStatus, sessionRuns, SESSIONS, stocksOpen } from '../src/lib/market'
import { withLatest } from '../src/lib/feed/live'
import { frontMonth } from '../src/lib/feed/contract'
import { aggregate, mergeCandles, parseYahoo } from '../src/lib/feed/candles'
import { simCandles } from '../src/data/simData'

const at = (iso) => Date.parse(iso) / 1000

describe('eastern time', () => {
  it('handles winter, summer and both clock changes', () => {
    expect(etParts(at('2026-01-15T14:30:00Z'))).toMatchObject({ date: '2026-01-15', minutes: 570 })
    expect(etParts(at('2026-07-15T13:30:00Z'))).toMatchObject({ date: '2026-07-15', minutes: 570 })
    expect(etToUnix('2026-03-08', 570)).toBe(at('2026-03-08T13:30:00Z'))
    expect(etToUnix('2026-11-01', 570)).toBe(at('2026-11-01T14:30:00Z'))
  })
  it('rolls the trading day at 6 PM and skips weekends', () => {
    expect(tradingDay(at('2026-12-22T22:59:00Z'))).toBe('2026-12-22') // Tue 5:59 PM
    expect(tradingDay(at('2026-12-22T23:00:00Z'))).toBe('2026-12-23')
    expect(tradingDay(at('2026-12-20T23:30:00Z'))).toBe('2026-12-21') // Sunday evening
    expect(tradingDay(at('2026-12-19T15:00:00Z'))).toBe('2026-12-21') // Saturday
    expect(tradingDay(at('2026-12-23T01:00:00Z'))).toBe('2026-12-23') // 8 PM Tue, already the 23rd in UTC
  })
})

describe('market status', () => {
  it.each([
    ['2026-12-22T15:00:00Z', 'regular', 'New York session'],
    ['2026-12-22T21:05:00Z', 'overnight', 'After hours'],
    ['2026-12-22T22:30:00Z', 'closed', 'Daily break'],
    ['2026-12-22T23:30:00Z', 'overnight', 'Overnight session'],
    ['2026-12-18T22:30:00Z', 'closed', 'Closed for the weekend'],
    ['2026-12-19T15:00:00Z', 'closed', 'Closed for the weekend'],
    ['2026-12-20T22:59:00Z', 'closed', 'Closed for the weekend'],
    ['2026-12-20T23:01:00Z', 'overnight', 'Overnight session'],
    ['2026-12-24T17:00:00Z', 'regular', 'New York session'],
    ['2026-12-24T18:20:00Z', 'closed', 'Closed for the holiday'],
    ['2026-12-25T15:00:00Z', 'closed', 'Closed for the holiday'],
    ['2026-12-26T15:00:00Z', 'closed', 'Closed for the weekend'],
    ['2027-01-18T15:00:00Z', 'overnight', 'Holiday hours'],
    ['2027-01-18T19:00:00Z', 'closed', 'Closed for the holiday'],
    ['2027-01-18T23:30:00Z', 'overnight', 'Overnight session'],
    ['2027-03-25T22:30:00Z', 'closed', 'Closed for the holiday'],
  ])('%s', (iso, phase, label) => expect(marketStatus(at(iso))).toMatchObject({ phase, label }))
  it('counts to the next open across a holiday weekend', () => {
    expect(marketStatus(at('2026-12-24T18:15:00Z')).minutesLeft).toBe((3 * 24 + 4) * 60 + 45) // Sunday at 6 PM
    expect(marketStatus(at('2027-01-18T18:00:00Z')).minutesLeft).toBe(300)
  })
  it.each([
    ['2026-12-22T14:29:00Z', false], ['2026-12-22T14:30:00Z', true], ['2026-12-22T20:59:00Z', true], ['2026-12-22T21:00:00Z', false],
    ['2026-12-24T17:59:00Z', true], ['2026-12-24T18:00:00Z', false], // closes at 1 on Christmas Eve
    ['2026-11-26T16:00:00Z', false], ['2026-12-25T16:00:00Z', false], ['2026-12-26T16:00:00Z', false],
  ])('stocks at %s: %s', (iso, open) => expect(stocksOpen(at(iso))).toBe(open))
  it('counts down', () => expect(marketStatus(at('2026-12-22T20:30:00Z')).minutesLeft).toBe(30))
})

describe('front month', () => {
  it.each([
    ['2026-12-11T15:00:00Z', 'ESZ26.CME'], ['2026-12-14T15:00:00Z', 'ESH27.CME'], ['2026-12-22T15:00:00Z', 'ESH27.CME'],
    ['2026-03-10T15:00:00Z', 'ESH26.CME'], ['2026-03-17T15:00:00Z', 'ESM26.CME'],
  ])('%s', (iso, ticker) => expect(frontMonth('ES=F', at(iso))).toBe(ticker))
  it('leaves stocks alone', () => expect(frontMonth('AAPL')).toBe('AAPL'))
})

describe('candles', () => {
  const hour = (iso, p) => ({ time: at(iso), open: p, high: p + 1, low: p - 1, close: p, volume: 1 })
  it('builds 4-hour bars by the clock even when an hour is missing', () => {
    const out = aggregate([hour('2026-12-21T23:00:00Z', 1), hour('2026-12-22T01:00:00Z', 2), hour('2026-12-22T02:00:00Z', 3), hour('2026-12-22T03:00:00Z', 4)], 14400)
    expect(out.map((c) => [c.open, c.close])).toEqual([[1, 3], [4, 4]])
  })
  it('snaps Yahoo’s half-finished last bar to its start', () => {
    const t = at('2026-12-22T15:00:00Z')
    const data = { chart: { result: [{ timestamp: [t, t + 300, t + 437], indicators: { quote: [{ open: [1, 2, 3], high: [1, 2, 4], low: [1, 2, 2], close: [1, 2, 3], volume: [1, 1, 0] }] } }] } }
    expect(parseYahoo(data, 300)).toEqual([
      { time: t, open: 1, high: 1, low: 1, close: 1, volume: 1 },
      { time: t + 300, open: 2, high: 4, low: 2, close: 3, volume: 1 },
    ])
  })
  it('starts hourly stock candles on the half hour, as the exchange does', () => {
    const t = at('2026-12-22T14:30:00Z') // 9:30 AM
    const stamps = [t, t + 3600, t + 7200 + 2823] // the newest is stamped with its last trade
    const row = [1, 2, 3]
    const data = { chart: { result: [{ timestamp: stamps, indicators: { quote: [{ open: row, high: row, low: row, close: row, volume: row }] } }] } }
    expect(parseYahoo(data, 3600, false).map((c) => c.time)).toEqual([t, t + 3600, t + 7200])
    expect(parseYahoo(data, 3600, true)[0].time).toBe(t - 1800)
    const minute = (i, p) => ({ time: t + i * 60, open: p, high: p, low: p, close: p, volume: 1 })
    const live = withLatest([{ ...minute(0, 5), low: 1 }], [minute(0, 5), minute(59, 6), minute(60, 7), minute(100, 8)], 3600, false)
    expect(live.map((c) => [c.time, c.open, c.low, c.close])).toEqual([[t, 5, 1, 6], [t + 3600, 7, 7, 8]])
  })
  it('survives an empty or broken response', () => {
    expect(parseYahoo({ chart: { result: [{ timestamp: 5, indicators: { quote: [{}] } }] } }, 60)).toBeNull()
    expect(parseYahoo({}, 60)).toBeNull()
    expect(parseYahoo({ chart: { result: null, error: {} } }, 60)).toBeNull()
  })
  it('merges with fresh data winning', () => {
    const c = (time, close) => ({ time, close })
    expect(mergeCandles([c(1, 1), c(2, 2), c(3, 3)], [c(2, 9), c(3, 9), c(4, 9)])).toEqual([c(1, 1), c(2, 9), c(3, 9), c(4, 9)])
  })
})

describe('sessions', () => {
  it('joins Asia across midnight into one run', () => {
    const bars = []
    for (let t = at('2026-12-21T23:00:00Z'); t < at('2026-12-22T22:00:00Z'); t += 1800) bars.push({ time: t, high: t, low: -t })
    const runs = sessionRuns(bars, SESSIONS.asia)
    expect(runs).toHaveLength(1)
    expect(etParts(runs[0].start)).toMatchObject({ date: '2026-12-21', minutes: 1200 })
    expect(etParts(runs[0].end)).toMatchObject({ date: '2026-12-22', minutes: 150 })
  })
})

describe('simulated prices', () => {
  const now = at('2026-12-22T15:02:00Z')
  it('agree across timeframes, never change, and keep moving', () => {
    const one = simCandles('ES=F', 60, now)
    const five = simCandles('ES=F', 300, now)
    expect(five.at(-1).close).toBe(one.at(-1).close)
    expect(simCandles('ES=F', 60, now)).toEqual(one)
    expect(simCandles('ES=F', 60, now + 60)).toHaveLength(one.length + 1)
    expect(one.every((c) => c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) && (c.close * 4) % 1 === 0)).toBe(true)
    expect(one.every((c, i) => !i || c.time > one[i - 1].time)).toBe(true)
  })
  it('stop over the weekend and exist only for futures', () => {
    expect(etParts(simCandles('ES=F', 60, at('2026-12-19T15:00:00Z')).at(-1).time)).toMatchObject({ date: '2026-12-18' })
    expect(simCandles('AAPL', 60, now)).toBeNull()
  })
})
