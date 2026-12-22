import { EXCHANGE_HOLIDAYS } from '../data/exchangeHolidays'
import { addDays, etParts, etToUnix, weekdayOf } from './time'

// Regular CME equity-index hours.
const OPEN = 9 * 60 + 30
const CLOSE = 16 * 60
const HALT = 17 * 60
const REOPEN = 18 * 60

/** Minute of the day trading stops, if it trades at all. */
const closeOn = (date) => ([0, 6].includes(weekdayOf(date)) ? 0 : EXCHANGE_HOLIDAYS[date] ?? HALT)

/** What the futures market is doing at `ts`, and when that next changes. */
export function marketStatus(ts) {
  const { date, minutes, weekday } = etParts(ts)
  const until = (phase, label, [day, m], nextLabel) =>
    ({ phase, label, nextLabel, minutesLeft: Math.max(0, (etToUnix(day, m) - ts) / 60) })
  const holiday = date in EXCHANGE_HOLIDAYS

  // Each session opens the evening before.
  if (minutes >= REOPEN && closeOn(addDays(date, 1))) {
    const next = addDays(date, 1)
    return closeOn(next) <= 13 * 60
      ? until('overnight', 'Holiday hours', [next, closeOn(next)], 'halts')
      : until('overnight', 'Overnight session', [next, OPEN], 'New York opens')
  }
  const close = closeOn(date)
  if (minutes < close) {
    if (close <= 13 * 60) return until('overnight', 'Holiday hours', [date, close], 'halts') // the stock market is shut
    if (minutes < OPEN) return until('overnight', 'Overnight session', [date, OPEN], 'New York opens')
    if (minutes < Math.min(CLOSE, close)) return until('regular', 'New York session', [date, Math.min(CLOSE, close)], 'closes')
    return until('overnight', 'After hours', [date, close], 'halts')
  }

  let evening = minutes < REOPEN ? date : addDays(date, 1)
  while (!closeOn(addDays(evening, 1))) evening = addDays(evening, 1)
  const label = holiday || (weekday > 0 && weekday < 5 && evening !== date) ? 'Closed for the holiday'
    : evening === date && weekday !== 0 ? 'Daily break' : 'Closed for the weekend'
  return until('closed', label, [evening, REOPEN], 'opens')
}

export const isOpen = (ts) => marketStatus(ts).phase !== 'closed'

/**
 * Whether US stocks are trading. On the days futures stop at 1:15 stocks stop at 1, and on every
 * other day futures close early, stocks don't open at all.
 */
export function stocksOpen(ts) {
  const { date, minutes, weekday } = etParts(ts)
  const early = EXCHANGE_HOLIDAYS[date]
  const close = early == null ? CLOSE : early > 13 * 60 ? 13 * 60 : 0
  return weekday > 0 && weekday < 6 && minutes >= OPEN && minutes < close
}

// One definition of each session, in ET minutes past midnight. Asia starts the evening before.
export const SESSIONS = {
  asia:   { label: 'Asia',     start: 20 * 60, end: 3 * 60,  hours: '8 PM – 3 AM' },
  london: { label: 'London',   start: 3 * 60,  end: 8 * 60,  hours: '3 – 8 AM' },
  ny:     { label: 'New York', start: 8 * 60,  end: 17 * 60, hours: '8 AM – 5 PM' },
}

export const KILL_ZONES = [
  { label: 'London open',  start: 2 * 60,  end: 5 * 60 },
  { label: 'New York open', start: 7 * 60, end: 10 * 60 },
  { label: 'London close', start: 10 * 60, end: 12 * 60 },
]

const inWindow = (minutes, { start, end }) =>
  start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end

/**
 * Split candles into contiguous runs that fall inside a window: one entry per day the session
 * appears, with its real first/last candle times and high/low.
 */
export function sessionRuns(candles, window) {
  const runs = []
  let run = null
  let previous = null
  for (const c of candles) {
    const { minutes } = etParts(c.time)
    if (inWindow(minutes, window)) {
      // More than 12 hours between two in-window candles means the session ended and came round again.
      if (!run || c.time - previous > 12 * 3600) {
        run = { start: c.time, end: c.time, high: c.high, low: c.low }
        runs.push(run)
      } else {
        run.end = c.time
        run.high = Math.max(run.high, c.high)
        run.low = Math.min(run.low, c.low)
      }
      previous = c.time
    } else run = null
  }
  return runs
}

export const weekdayName = (date) =>
  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayOf(date)]
