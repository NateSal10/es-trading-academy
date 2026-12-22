import { useEffect, useMemo } from 'react'
import useDesk, { samePrices } from '../../store/desk'
import { useFeed } from '../../lib/feed/feed'
import { TIMEFRAMES } from '../../lib/feed/candles'
import { canTrade, withLatest } from '../../lib/feed/live'
import { useNow } from '../../lib/hooks'
import { isFuture, shortSymbol } from '../../lib/instruments'

const NONE = []
const LATE = 60000 // the 1-minute feed is asked every 10 seconds, so a minute without news is a problem

/** Why live prices can't be traded on right now, or null. */
function whyBlocked(minute, order, symbol, now) {
  const name = shortSymbol(symbol)
  const bar = minute.candles.at(-1)
  if (order?.symbol === symbol && !samePrices(order, minute)) return `Waiting for the ${name} prices this order was opened on.`
  if (!bar) return `Waiting for ${name} prices.`
  if (minute.stale || now * 1000 - minute.updatedAt > LATE) return 'Prices have stopped updating. You can trade again once they’re back.'
  return canTrade(symbol, bar, now) ? null : 'The market is closed. You can trade again once prices are moving.'
}

/** What the desk is looking at: the candles to draw, and the price and bar orders trade against. */
export function useDeskPrices() {
  const symbol = useDesk((s) => s.symbol)
  const timeframe = useDesk((s) => s.timeframe)
  const replay = useDesk((s) => s.replay)
  const feed = useFeed(symbol, timeframe)
  const minute = useFeed(replay ? null : symbol, '1m')
  const order = useDesk((s) => s.order)
  const now = useNow(5000)
  const { seconds } = TIMEFRAMES[timeframe]

  // A new symbol or timeframe was picked mid-replay; carry on once its candles are here. Ones left
  // from an earlier look may be hours old, so wait for the refresh, unless that has failed.
  useEffect(() => {
    if (replay?.waiting && feed.status === 'ready' && (feed.stale || Date.now() - feed.updatedAt < LATE)) useDesk.getState().resumeReplay(feed)
  }, [replay?.waiting, feed])

  const live = useMemo(
    () => (feed.source && feed.source === minute.source ? withLatest(feed.candles, minute.candles, seconds, isFuture(symbol)) : feed.candles),
    [feed.source, feed.candles, minute.source, minute.candles, seconds, symbol],
  )
  const replayed = useMemo(
    () => (replay && !replay.waiting ? replay.candles.slice(0, replay.index) : NONE),
    [replay],
  )

  const candles = replay ? replayed : live
  const bar = replay ? candles.at(-1) : minute.candles.at(-1)
  return {
    symbol, timeframe, seconds, replay, feed, candles,
    bar: bar ?? null,
    last: bar?.close ?? null,
    source: replay ? null : minute.source,
    contract: replay ? null : minute.contract,
    blocked: replay ? null : whyBlocked(minute, order, symbol, now),
    simulated: feed.source === 'sim' || (!replay && minute.source === 'sim'),
  }
}
