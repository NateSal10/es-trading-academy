import { describe, expect, it } from 'vitest'
import { runBacktest, windowRanges } from '../src/lib/backtest/run'
import { checkRules, defaultRules, makeCondition, restoreRules } from '../src/lib/backtest/rules'
import { tradesToCsv } from '../src/lib/backtest/csv'
import { ema, rsi, sma, vwap } from '../src/lib/indicators'
import { simCandles } from '../src/data/simData'
import { fairValueGaps, liquidityLevels, openingBoxes, orderBlocks } from '../src/lib/chart/zones'
import { Timeline } from '../src/lib/chart/timeline'

const START = Date.parse('2026-12-22T13:00:00Z') / 1000 // 8:00 AM ET
const bars = (list, step = 300, start = START) => list.map(([open, high, low, close], i) => ({ time: start + i * step, open, high, low, close, volume: 10 }))
const flat = (n, p = 100) => Array.from({ length: n }, () => [p, p + 1, p - 1, p])
const rules = (patch) => ({ ...defaultRules(), commission: 0, startingBalance: 10000, ...patch })
const cond = (type, patch) => ({ ...makeCondition(type), ...patch })

describe('indicators', () => {
  it('match known values', () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5])
    expect(ema([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4])
    // Wilder's own example series
    const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03]
    const line = rsi(closes, 14)
    expect(line[13]).toBeNull()
    expect(line[14]).toBeCloseTo(70.46, 1)
    expect(line[15]).toBeCloseTo(66.25, 1)
  })
  it('restart VWAP at 6 PM ET', () => {
    const c = [22.5, 23, 23.5].map((h, i) => ({ time: Date.parse('2026-12-22T00:00:00Z') / 1000 + h * 3600, high: (i + 1) * 10, low: (i + 1) * 10, close: (i + 1) * 10, volume: 1 }))
    expect(vwap(c)).toEqual([10, 20, 25])
  })
})

describe('entries', () => {
  const cross = bars([...flat(5), [100, 104, 100, 103], [103.5, 104, 103, 104], [104, 125, 103, 120], ...flat(3, 120)])
  it('go in at the open after the signal, never on it', () => {
    const { trades } = runBacktest(cross, rules({ conditions: [cond('ma_cross', { period: 3 })], direction: 'LONG' }))
    expect(trades[0]).toMatchObject({ side: 'LONG', entry: 103.5, sl: 93.5, tp: 123.5, exit: 123.5, pnl: 1000, reason: 'target', entryIndex: 6, exitIndex: 7, bars: 2 })
  })
  it('trade the mirror image when set to both', () => {
    const down = bars([...flat(5), [100, 100, 96, 97], [96.5, 97, 96, 96], [96, 97, 70, 75], ...flat(3, 75)])
    const { trades } = runBacktest(down, rules({ conditions: [cond('ma_cross', { period: 3 })], direction: 'BOTH' }))
    expect(trades[0]).toMatchObject({ side: 'SHORT', entry: 96.5, exit: 76.5, pnl: 1000 })
  })
  it('take commission per contract', () => {
    const { trades, metrics } = runBacktest(cross, rules({ conditions: [cond('ma_cross', { period: 3 })], direction: 'LONG', contracts: 2, commission: 4 }))
    expect(trades[0].pnl).toBe(1992)
    expect(metrics.net).toBe(1992)
  })
  it('respect the clock and stay in one trade at a time', () => {
    const { trades } = runBacktest(bars(flat(60)), rules({ conditions: [cond('time_window', { start: '09:00', end: '09:30' })], direction: 'LONG' }))
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ reason: 'end', entryIndex: 12, pnl: 0 })
  })
  it('join rules with and, or', () => {
    const never = cond('range_price', { high: 5, low: 1 })
    const always = (join) => cond('range_price', { high: 500, low: 1, join })
    expect(runBacktest(bars(flat(9)), rules({ conditions: [never, always('AND')], direction: 'LONG' })).trades).toHaveLength(0)
    expect(runBacktest(bars(flat(9)), rules({ conditions: [never, always('OR')], direction: 'LONG' })).trades).toHaveLength(1)
  })
})

describe('break and retest', () => {
  // 8:00–8:15 range is 90–110, middle 100. Breaks up at 8:20, comes back at 8:30.
  const base = [[100, 110, 95, 105], [105, 108, 90, 100], [100, 106, 98, 104], [104, 109, 103, 108], [108, 115, 107, 114], [114, 116, 105, 106]]
  const only = (patch) => rules({ conditions: [cond('break_retest', { reward: 2 })], direction: 'BOTH', ...patch })
  it('waits for the middle, not just the edge', () => {
    const { trades } = runBacktest(bars([...base, [106, 107, 99, 103], [103, 121, 102, 120], ...flat(2, 120)]), only())
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ side: 'LONG', entry: 100, sl: 90, tp: 120, exit: 120, pnl: 1000, r: 2, entryIndex: 6 })
  })
  it('takes no trade if price never comes back', () => {
    expect(runBacktest(bars([...base, ...flat(5, 130)]), only()).trades).toHaveLength(0)
  })
  it('only trades the chosen direction', () => {
    expect(runBacktest(bars([...base, [106, 107, 99, 103], ...flat(2, 120)]), only({ direction: 'SHORT' })).trades).toHaveLength(0)
  })
  it('is used up by a retest its other rules rejected, and never leaks into a later signal', () => {
    const candles = bars([...base, [106, 107, 99, 103], ...flat(20, 103)])
    const { trades } = runBacktest(candles, only({ conditions: [cond('break_retest', { reward: 2 }), cond('time_window', { start: '09:00', end: '10:00' })] }))
    expect(trades).toHaveLength(0)
  })
  it('does not know the range until its window has closed', () => {
    const c = bars(base)
    const clock = c.map((b, i) => ({ minutes: 480 + i * 5, day: 'x' }))
    expect(windowRanges(clock, c, '08:00', '08:15').at.slice(0, 4).map((r) => r && [r.low, r.high])).toEqual([null, null, null, [90, 110]])
  })
})

describe('results', () => {
  it('add up on a long simulated run', () => {
    const candles = simCandles('ES=F', 300, Date.parse('2026-12-22T15:00:00Z') / 1000)
    const result = runBacktest(candles, defaultRules())
    const { trades, metrics, equity } = result
    expect(trades.length).toBeGreaterThan(20)
    expect(equity).toHaveLength(candles.length)
    expect(equity.at(-1).balance).toBeCloseTo(50000 + trades.reduce((s, t) => s + t.pnl, 0), 2)
    expect(metrics.net).toBeCloseTo(equity.at(-1).balance - 50000, 2)
    expect(new Set(trades.map((t) => t.side))).toEqual(new Set(['LONG', 'SHORT']))
    for (const [i, t] of trades.entries()) {
      const during = candles.slice(t.entryIndex, t.exitIndex + 1)
      expect(Math.min(...during.map((c) => c.low))).toBeLessThanOrEqual(t.exit)
      expect(Math.max(...during.map((c) => c.high))).toBeGreaterThanOrEqual(t.exit)
      if (i) expect(t.entryIndex).toBeGreaterThan(trades[i - 1].exitIndex)
    }
  })
  it('do not change when later candles arrive', () => {
    const now = Date.parse('2026-12-22T15:00:00Z') / 1000
    const all = simCandles('NQ=F', 300, now)
    const r = { ...defaultRules(), symbol: 'NQ=F', stop: 40, target: 80 }
    const early = runBacktest(all.slice(0, 1500), r).trades.slice(0, -1)
    const late = runBacktest(all, r).trades.slice(0, early.length)
    const strip = (t) => [t.entry, t.exit, t.openedAt, t.closedAt]
    expect(late.map(strip)).toEqual(early.map(strip))
  })
  it('handle no trades and no candles', () => {
    expect(runBacktest([], defaultRules()).metrics).toMatchObject({ trades: 0, net: 0, winRate: null })
  })
  it('keep the minus sign in the spreadsheet', () => {
    const { trades } = runBacktest(bars([...flat(5), [100, 104, 100, 103], [103, 104, 90, 91], ...flat(2, 90)]), rules({ conditions: [cond('ma_cross', { period: 3 })], direction: 'LONG' }))
    expect(tradesToCsv(trades).split('\r\n')[1]).toContain('93.00,93.00,123.00,-500.00,-1.00')
  })
})

describe('checking rules', () => {
  it('explains what is missing', () => {
    expect(checkRules(defaultRules(), 300).ok).toBe(true)
    expect(checkRules(rules({ conditions: [cond('time_window')] }), 300).form).toMatch(/which way/)
    const box = cond('break_retest')
    expect(checkRules(rules({ conditions: [box] }), 1800).conditions[box.id]).toMatch(/smaller candles/)
    expect(checkRules(rules({ conditions: [box] }), 900).ok).toBe(true)
    const price = cond('range_price')
    expect(checkRules(rules({ conditions: [price], direction: 'LONG' })).conditions[price.id]).toMatch(/both prices/)
  })
  it('falls back when saved rules are from another version', () => {
    expect(restoreRules({ conditions: [{ type: 'ema_cross' }] }).conditions[0].type).toBe('ma_cross')
    expect(restoreRules(null).conditions).toHaveLength(2)
  })
})

describe('chart zones', () => {
  it('find an open gap and drop it once touched', () => {
    const gap = [[10, 11, 9, 11], [11, 15, 11, 15], [15, 17, 13, 16], [16, 18, 14, 17]]
    expect(fairValueGaps(bars(gap))).toEqual([{ side: 'up', top: 13, bottom: 11, start: START + 300 }])
    expect(fairValueGaps(bars([...gap, [17, 17, 13, 14]]))).toEqual([])
  })
  it('find order blocks and untouched swings', () => {
    expect(orderBlocks(bars([[10, 11, 8, 9], [9, 14, 9, 14], [14, 15, 12, 15]]))).toEqual([{ side: 'up', top: 11, bottom: 8, start: START }])
    const peak = bars([1, 2, 3, 4, 5, 9, 5, 4, 3, 2, 1].map((p) => [p, p, p, p]))
    expect(liquidityLevels(peak)).toEqual([{ side: 'down', price: 9, start: START + 1500 }])
  })
  it('measure the 8:00 box', () => {
    expect(openingBoxes(bars([[1, 5, 1, 2], [2, 6, 2, 3], [3, 4, 0, 1], [1, 99, 1, 9]]))).toEqual([{ top: 6, bottom: 0, start: START, end: START + 3 * 3600 }])
  })
})

describe('timeline', () => {
  const t = new Timeline([0, 60, 120, 1000], 60)
  it('goes both ways, including past the ends', () => {
    expect([0, 90, 120, 1060, -60].map((x) => t.indexOf(x))).toEqual([0, 1.5, 2, 4, -1])
    expect(t.indexOf(500)).toBeCloseTo(2.99)
    expect([-1, 0, 3, 5].map((i) => t.timeAt(i))).toEqual([-60, 0, 1000, 1120])
  })
})
