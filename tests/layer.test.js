import { expect, test } from 'vitest'
import { paintEdges } from '../src/lib/chart/layer'

const colors = { blue: 'blue', red: 'red', ink: 'ink', surface: 'white' }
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
