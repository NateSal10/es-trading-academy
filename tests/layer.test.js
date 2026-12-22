import { expect, test } from 'vitest'
import { Layer, paintEdges, paintZoneLabels, paintZones } from '../src/lib/chart/layer'
import { Timeline } from '../src/lib/chart/timeline'

const colors = { up: 'green', down: 'red', ink: 'ink', ground: 'white' }
const canvas = () => {
  const drawn = []
  let fillStyle
  return {
    drawn, measureText: (t) => ({ width: t.length * 6 }), fillRect() {},
    set fillStyle(c) { fillStyle = c }, get fillStyle() { return fillStyle },
    fillText(text, x, y) { drawn.push({ text, y }) },
  }
}

test('order lines off the scale are named at the edge they lie beyond', () => {
  const ctx = canvas()
  const lines = [
    { label: 'Target +$2,000', price: 6040, tone: 'up' },
    { label: 'Long', price: 6000, tone: 'ink' },
    { label: 'Stop −$500', price: 5990, tone: 'down' },
  ]
  // 400px tall, 6010 at the top and 5995 at the bottom
  paintEdges(ctx, { width: 600, height: 400 }, { y: (p) => ((6010 - p) / 15) * 400 }, { lines, colors })
  expect(ctx.drawn.map((d) => d.text)).toEqual(['Target +$2,000 at 6,040.00, above', 'Stop −$500 at 5,990.00, below'])
  expect(ctx.drawn[0].y).toBeLessThan(30)
  expect(ctx.drawn[1].y).toBeGreaterThan(370)
})

test('a session is tinted from the edge of its first candle to the edge of its last', () => {
  const layer = new Layer(() => {})
  layer.chart = { timeScale: () => ({ logicalToCoordinate: (i) => 5 + i * 10, options: () => ({ barSpacing: 10 }) }) }
  layer.timeline = new Timeline([0, 60, 120, 180, 3600], 60) // trading stops for a while after the fourth
  const boxes = []
  const ctx = {
    measureText: (t) => ({ width: t.length * 6 }),
    fillRect(x, y, w) { boxes.push([this.fillStyle, this.globalAlpha, Math.round(x), Math.round(x + w)]) },
    fillText(text, x) { boxes.push([text, x]) },
  }
  const data = {
    bands: [{ start: 0, end: 120, color: 'azure', label: 'A' }, { start: 120, end: 240, color: 'violet', label: 'B' }],
    colors: { azure: 'blue', violet: 'purple', shade: 0.07 },
  }
  paintZones(ctx, { width: 600, height: 400 }, layer.scale, data)
  expect(boxes).toEqual([['blue', 0.07, 0, 20], ['purple', 0.07, 20, 40]])
  boxes.length = 0
  paintZoneLabels(ctx, { width: 600, height: 400 }, layer.scale, data)
  expect(boxes).toEqual([['A', 5], ['B', 25]]) // the names alone, with nothing behind them
})
