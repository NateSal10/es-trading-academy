import { useEffect, useMemo } from 'react'
import useDesk from '../../store/desk'
import { useFeed } from '../../lib/feed/feed'
import { TIMEFRAMES } from '../../lib/feed/candles'
import { withLatest } from '../../lib/feed/live'
import { isFuture } from '../../lib/instruments'

const NONE = []

/** What the desk is looking at: the candles to draw, and the price and bar orders trade against. */
export function useDeskPrices() {
  const symbol = useDesk((s) => s.symbol)
  const timeframe = useDesk((s) => s.timeframe)
  const replay = useDesk((s) => s.replay)
  const feed = useFeed(symbol, timeframe)
  const minute = useFeed(replay ? null : symbol, '1m')
  const { seconds } = TIMEFRAMES[timeframe]

  // A new symbol or timeframe was picked mid-replay; carry on once its candles are here.
  useEffect(() => {
    if (replay?.waiting && feed.status === 'ready') useDesk.getState().resumeReplay(feed.candles)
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
    contract: minute.contract,
    simulated: feed.source === 'sim' || (!replay && minute.source === 'sim'),
  }
}
