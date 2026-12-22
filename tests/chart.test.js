import { describe, expect, it } from 'vitest'
import { ema, rsi, vwap } from '../src/lib/indicators'
import { fairValueGaps, liquidityLevels, openingBoxes, orderBlocks } from '../src/lib/chart/zones'
import { Timeline } from '../src/lib/chart/timeline'
import { dragDrawing, Layer } from '../src/lib/chart/layer'

const START = Date.parse('2026-12-22T13:00:00Z') / 1000 // 8:00 AM ET
const bars = (list, step = 300, start = START) => list.map(([open, high, low, close], i) => ({ time: start + i * step, open, high, low, close, volume: 10 }))

describe('indicators', () => {
  it('match known values', () => {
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

describe('drawings on another timeframe', () => {
  const layer = new Layer(() => {})
  // The chart library answers 0 for anything but a whole bar.
  layer.chart = { timeScale: () => ({ logicalToCoordinate: (i) => (Number.isInteger(i) ? 100 + i * 10 : 0) }) }
  layer.series = { priceToCoordinate: (p) => p }
  layer.timeline = new Timeline([0, 300, 600, 900], 300)
  it('places a time between two candles between them', () => {
    expect([0, 150, 300, 540].map(layer.scale.x)).toEqual([100, 105, 110, 118])
  })
  it('keeps its times when moved straight up', () => {
    const at = (x, y) => ({ time: layer.timeline.timeAt((x - 100) / 10), price: y })
    const line = { type: 'line', p1: { time: 60, price: 1 }, p2: { time: 540, price: 2 } }
    expect(dragDrawing(line, 'move', [105, 0], [106, 5], layer.scale, at)).toEqual({ p1: { time: 60, price: 6 }, p2: { time: 540, price: 7 } })
    expect(dragDrawing(line, 'move', [105, 0], [115, 0], layer.scale, at).p2.time).toBe(900)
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
