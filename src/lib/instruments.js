// Contract specs. `point` is dollars per 1.00 of price, `tick` is the minimum price move and `stop` is
// where a new ticket's stop starts: about half a day's loss limit on one full-size contract.
export const FUTURES = {
  'ES=F':  { root: 'ES',  name: 'E-mini S&P 500',        point: 50, tick: 0.25, stop: 10, simBase: 6800 },
  'MES=F': { root: 'MES', name: 'Micro E-mini S&P 500',  point: 5,  tick: 0.25, stop: 10, simBase: 6800 },
  'NQ=F':  { root: 'NQ',  name: 'E-mini Nasdaq-100',     point: 20, tick: 0.25, stop: 30, simBase: 25000 },
  'MNQ=F': { root: 'MNQ', name: 'Micro E-mini Nasdaq-100', point: 2, tick: 0.25, stop: 30, simBase: 25000 },
}

export const FUTURES_SYMBOLS = Object.keys(FUTURES)

export const isFuture = (symbol) => symbol in FUTURES
export const pointValue = (symbol) => FUTURES[symbol]?.point ?? 1
export const tickSize = (symbol) => FUTURES[symbol]?.tick ?? 0.01
export const shortSymbol = (symbol = '') => FUTURES[symbol]?.root ?? symbol.replace(/=F$/, '')
export const symbolName = (symbol) => FUTURES[symbol]?.name ?? 'Stock or ETF, $1 a point per share'
export const unitName = (symbol, n = 1) =>
  isFuture(symbol) ? (n === 1 ? 'contract' : 'contracts') : (n === 1 ? 'share' : 'shares')

export function roundToTick(price, symbol) {
  const tick = tickSize(symbol)
  return +(Math.round(price / tick) * tick).toFixed(2)
}

/** A sensible starting stop distance: fixed points for futures, 1% of price for anything else. */
export function defaultStop(symbol, price) {
  const f = FUTURES[symbol]
  if (f) return f.stop
  return Math.max(0.05, +((price ?? 100) * 0.01).toFixed(2))
}

/** Turn what someone typed ("es", "ES", "aapl ") into a feed symbol, or null if it can't be one. */
export function parseSymbol(input) {
  const s = (input ?? '').trim().toUpperCase()
  if (!s) return null
  if (FUTURES[s]) return s
  if (FUTURES[`${s}=F`]) return `${s}=F`
  return /^[\^A-Z0-9][A-Z0-9.\-=]{0,14}$/.test(s) ? s : null
}
