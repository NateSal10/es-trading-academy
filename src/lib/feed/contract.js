import { FUTURES } from '../instruments'
import { addDays, etParts, weekdayOf } from '../time'

const QUARTERS = [['03', 'H'], ['06', 'M'], ['09', 'U'], ['12', 'Z']]

export function thirdFriday(year, month) {
  let day = `${year}-${month}-01`
  while (weekdayOf(day) !== 5) day = addDays(day, 1)
  return addDays(day, 14)
}

/**
 * The contract most people are trading. Volume moves to the next quarter on the Monday of expiry
 * week, four days before the third Friday.
 */
export function frontMonth(symbol, ts = Date.now() / 1000) {
  const spec = FUTURES[symbol]
  if (!spec) return symbol
  const { date } = etParts(ts)
  const year = +date.slice(0, 4)
  for (const [month, code] of QUARTERS) {
    if (date < addDays(thirdFriday(year, month), -4)) return `${spec.root}${code}${String(year).slice(2)}.CME`
  }
  return `${spec.root}H${String(year + 1).slice(2)}.CME`
}
