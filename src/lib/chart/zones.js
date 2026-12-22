// Finds the price areas the Layers menu can draw. Only areas that are still untouched are returned,
// looking back over the most recent candles.

import { etParts, etToUnix } from '../time'

const LOOKBACK = 300

/** For each index, the lowest low and highest high of every candle after it. */
function futureExtremes(data) {
  const low = new Array(data.length).fill(Infinity)
  const high = new Array(data.length).fill(-Infinity)
  for (let i = data.length - 2; i >= 0; i--) {
    low[i] = Math.min(low[i + 1], data[i + 1].low)
    high[i] = Math.max(high[i + 1], data[i + 1].high)
  }
  return { low, high }
}

/** Three-candle gaps that price hasn't come back to. */
export function fairValueGaps(candles) {
  const data = candles.slice(-LOOKBACK)
  const { low, high } = futureExtremes(data)
  const out = []
  for (let i = 1; i < data.length - 1; i++) {
    const before = data[i - 1]
    const after = data[i + 1]
    if (before.high < after.low && low[i + 1] > after.low) {
      out.push({ side: 'up', top: after.low, bottom: before.high, start: data[i].time })
    } else if (before.low > after.high && high[i + 1] < after.high) {
      out.push({ side: 'down', top: before.low, bottom: after.high, start: data[i].time })
    }
  }
  return out.slice(-8)
}

/** The last opposite candle before a strong move, while price hasn't traded beyond it. */
export function orderBlocks(candles) {
  const data = candles.slice(-LOOKBACK)
  const { low, high } = futureExtremes(data)
  const out = []
  for (let i = 0; i < data.length - 1; i++) {
    const c = data[i]
    const next = data[i + 1]
    const strong = Math.abs(next.close - next.open) > (next.high - next.low) * 0.45
    if (!strong) continue
    if (c.close < c.open && next.close > next.open && next.close > c.high && low[i] > c.low) {
      out.push({ side: 'up', top: c.high, bottom: c.low, start: c.time })
    } else if (c.close > c.open && next.close < next.open && next.close < c.low && high[i] < c.high) {
      out.push({ side: 'down', top: c.high, bottom: c.low, start: c.time })
    }
  }
  return out.slice(-5)
}

/** Swing highs and lows that haven't been taken out, where stops tend to sit. */
export function liquidityLevels(candles, width = 5) {
  const data = candles.slice(-LOOKBACK)
  const { low, high } = futureExtremes(data)
  const out = []
  for (let i = width; i < data.length - width; i++) {
    let top = true
    let bottom = true
    for (let k = i - width; k < i; k++) {
      if (data[k].high > data[i].high) top = false
      if (data[k].low < data[i].low) bottom = false
    }
    if (top && high[i] < data[i].high) out.push({ side: 'down', price: data[i].high, start: data[i].time })
    if (bottom && low[i] > data[i].low) out.push({ side: 'up', price: data[i].low, start: data[i].time })
  }
  return out.slice(-6)
}

/** The 8:00–8:15 AM range for each day, held until 11 AM. */
export function openingBoxes(candles) {
  const boxes = new Map()
  for (const c of candles) {
    const { date, minutes } = etParts(c.time)
    if (minutes < 480 || minutes >= 495) continue
    const box = boxes.get(date)
    if (!box) boxes.set(date, { top: c.high, bottom: c.low, start: c.time, end: etToUnix(date, 660) })
    else {
      box.top = Math.max(box.top, c.high)
      box.bottom = Math.min(box.bottom, c.low)
    }
  }
  return [...boxes.values()]
}
