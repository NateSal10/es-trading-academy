import { candleStart } from './candles'
import { isFuture } from '../instruments'
import { isOpen } from '../market'
import { barDay, etParts, tradingDay } from '../time'

/**
 * Bring a chart's candles up to the latest 1-minute price, so the last candle and the price you
 * trade at always match even though the two are fetched at different moments.
 */
export function withLatest(candles, minutes, seconds, futures = true) {
  if (!candles.length || !minutes.length) return candles
  if (seconds === 60) return minutes.length > candles.length / 2 ? minutes : candles
  const last = candles[candles.length - 1]
  if (seconds >= 86400) {
    const day = barDay(last.time)
    const bar = { ...last }
    for (let i = minutes.length - 1, newest = true; i >= 0 && tradingDay(minutes[i].time) === day; i--) {
      if (newest) bar.close = minutes[i].close
      newest = false
      bar.high = Math.max(bar.high, minutes[i].high)
      bar.low = Math.min(bar.low, minutes[i].low)
    }
    return [...candles.slice(0, -1), bar]
  }
  const out = candles.slice(0, -1)
  let bar = { ...last }
  let start = minutes.length
  while (start > 0 && minutes[start - 1].time >= last.time) start--
  for (let i = start; i < minutes.length; i++) {
    const m = minutes[i]
    if (m.time < last.time + seconds) {
      bar.high = Math.max(bar.high, m.high)
      bar.low = Math.min(bar.low, m.low)
      bar.close = m.close
    } else {
      if (seconds > 3600) break // 4-hour bars wait for their own feed to open the next one
      const time = candleStart(m.time, seconds, futures)
      if (time > bar.time) {
        out.push(bar)
        bar = { time, open: m.open, high: m.high, low: m.low, close: m.close, volume: m.volume }
      } else {
        bar.high = Math.max(bar.high, m.high)
        bar.low = Math.min(bar.low, m.low)
        bar.close = m.close
      }
    }
  }
  out.push(bar)
  return out
}

/**
 * Live orders need prices that are still moving, in a market that is open. Yahoo's futures run about
 * 10 minutes behind, so its last prices keep arriving for a while after the close.
 */
export function canTrade(symbol, bar, now) {
  if (!bar || now - bar.time >= 30 * 60) return false
  if (isFuture(symbol)) return isOpen(now)
  const { minutes, weekday } = etParts(now)
  return weekday > 0 && weekday < 6 && minutes >= 9 * 60 + 30 && minutes < 16 * 60
}
