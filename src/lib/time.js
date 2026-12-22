// Eastern Time helpers. Everything the app shows or groups by is ET, because that is what the
// CME equity-index session runs on. Offsets are cached per UTC hour, so mapping thousands of
// candles stays cheap and daylight saving is always right.

const offsets = new Map()
const offsetFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
})

/** Seconds to add to a UTC timestamp to get ET wall-clock time (-14400 or -18000). */
export function etOffset(ts) {
  const hour = Math.floor(ts / 3600)
  let offset = offsets.get(hour)
  if (offset === undefined) {
    const p = {}
    for (const { type, value } of offsetFormat.formatToParts(new Date(hour * 3600000))) p[type] = +value
    offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - hour * 3600
    offsets.set(hour, offset)
  }
  return offset
}

const pad = (n) => String(n).padStart(2, '0')

/** ET wall-clock parts for a unix timestamp in seconds. */
export function etParts(ts) {
  const d = new Date((ts + etOffset(ts)) * 1000)
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes()
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    minutes,
    seconds: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  }
}

/** Unix seconds for an ET date ('YYYY-MM-DD') and minutes past midnight. */
export function etToUnix(date, minutes = 0) {
  const [y, m, d] = date.split('-').map(Number)
  const wall = Date.UTC(y, m - 1, d) / 1000 + minutes * 60
  const guess = wall - etOffset(wall)
  return wall - etOffset(guess)
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay()

export const SESSION_START = 18 * 60 // Globex opens at 6 PM ET

/**
 * The CME trading day a moment belongs to. The day rolls at 6 PM ET, so Sunday evening is
 * Monday's session, and anything over the weekend counts toward Monday.
 */
export function tradingDay(ts) {
  const { date, minutes } = etParts(ts)
  let day = minutes >= SESSION_START ? addDays(date, 1) : date
  while (weekdayOf(day) === 0 || weekdayOf(day) === 6) day = addDays(day, 1)
  return day
}

/** The day a daily candle covers. Yahoo stamps them at midnight, except the newest, which carries the last trade. */
export function barDay(ts) {
  const { date, minutes } = etParts(ts)
  return minutes === 0 ? date : tradingDay(ts)
}

export const tradingDayOf = (isoDate) => {
  const ms = Date.parse(isoDate)
  return Number.isNaN(ms) ? null : tradingDay(ms / 1000)
}

export const nowSeconds = () => Math.floor(Date.now() / 1000)

const formats = new Map()
export function formatET(ts, options) {
  const key = JSON.stringify(options)
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...options }))
  return formats.get(key).format(new Date(ts * 1000))
}

export const formatTime = (ts) => formatET(ts, { hour: 'numeric', minute: '2-digit' })
export const formatDay = (ts) => formatET(ts, { weekday: 'short', month: 'short', day: 'numeric' })
export const formatDateTime = (ts) => formatET(ts, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Format a 'YYYY-MM-DD' key without any timezone shifting it to the day before. */
export function formatDateKey(date, options = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${date}T12:00:00Z`))
}
