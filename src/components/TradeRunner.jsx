import { useEffect } from 'react'
import useDesk from '../store/desk'
import { useFeed } from '../lib/feed/feed'

/**
 * Watches the market for the live order from anywhere in the app. Fills are judged on 1-minute
 * prices whatever the chart shows, so changing timeframe or tab never changes the outcome.
 */
export default function TradeRunner() {
  const symbol = useDesk((s) => (s.order?.mode === 'live' ? s.order.symbol : null))
  const feed = useFeed(symbol, '1m')
  useEffect(() => {
    if (symbol && feed.status === 'ready') useDesk.getState().tickLive(feed)
  }, [symbol, feed])
  return null
}
