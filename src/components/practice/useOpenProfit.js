import useDesk, { samePrices } from '../../store/desk'
import { useFeed } from '../../lib/feed/feed'
import { profit } from '../../lib/trading/engine'

/** Profit or loss on the open position, or null if there isn't one or its own prices can't be reached. */
export function useOpenProfit() {
  const order = useDesk((s) => s.order)
  const replayed = useDesk((s) => s.replay?.candles[s.replay.index - 1]?.close)
  const live = useFeed(order?.mode === 'live' ? order.symbol : null, '1m')
  if (order?.status !== 'open' || !samePrices(order, live)) return null
  const last = order.mode === 'live' ? live.candles.at(-1)?.close : replayed
  return last == null ? null : profit(order, last)
}
