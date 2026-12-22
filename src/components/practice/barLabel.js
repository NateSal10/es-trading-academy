import { formatET } from '../../lib/time'

/** The moment a replay has reached: the end of its newest candle, or the date on daily candles. */
export const clockLabel = (bar, seconds) => (seconds < 86400
  ? formatET(bar.time + seconds, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  : formatET(bar.time, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))
