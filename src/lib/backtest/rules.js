// What a backtest rule can be: its defaults, how it reads in a sentence, and what makes it invalid.

import { newId } from '../id'
import { roundToTick, tickSize } from '../instruments'

export const toMinutes = (hhmm) => {
  const [h, m] = (hhmm || '').split(':').map(Number)
  return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : NaN
}

const clock = (hhmm) => {
  const minutes = toMinutes(hhmm)
  if (Number.isNaN(minutes)) return '?'
  const h = Math.floor(minutes / 60)
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const span = (c) => `${clock(c.start)} to ${clock(c.end)}`
const badWindow = (c) => {
  const start = toMinutes(c.start)
  const end = toMinutes(c.end)
  if (Number.isNaN(start) || Number.isNaN(end)) return 'Enter both times.'
  return start === end ? 'The two times need to be different.' : null
}
// Trades are entered as a candle opens, so one has to open inside the window.
const noCandleOpens = (c, seconds) => {
  const problem = badWindow(c)
  if (problem || !seconds) return problem
  const bar = seconds / 60
  const start = toMinutes(c.start)
  const length = (toMinutes(c.end) - start + 1440) % 1440
  return (bar - (start % bar)) % bar < length ? null : `No ${bar >= 60 ? `${bar / 60}-hour` : `${bar}-minute`} candle opens in this window. Widen it or use smaller candles.`
}
const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
// A range can only be measured when candles start and end on its edges.
const badRange = (c, seconds) => {
  const problem = badWindow(c)
  if (problem || !seconds) return problem
  const bar = seconds / 60
  return toMinutes(c.start) % bar || toMinutes(c.end) % bar
    ? `This range needs smaller candles than ${bar >= 60 ? `${bar / 60}-hour` : `${bar}-minute`} ones.`
    : null
}

const VWAP_TEXT = { above: 'above', below: 'below', crosses_above: 'crosses above', crosses_below: 'crosses below' }
const MIRROR = { above: 'below', below: 'above', crosses_above: 'crosses_below', crosses_below: 'crosses_above' }

export const CONDITIONS = {
  ma_cross: {
    label: 'Moving average cross',
    defaults: { ma: 'EMA', period: 20, direction: 'above' },
    text: (c) => `Price crosses ${c.direction} the ${c.period} ${c.ma}`,
    problem: (c) => (whole(c.period, 2, 400) ? null : 'Use a period from 2 to 400.'),
    mirror: (c) => ({ ...c, direction: MIRROR[c.direction] }),
  },
  vwap: {
    label: 'VWAP',
    defaults: { operator: 'above' },
    text: (c) => `Price ${c.operator.startsWith('crosses') ? '' : 'is '}${VWAP_TEXT[c.operator]} VWAP`,
    problem: () => null,
    mirror: (c) => ({ ...c, operator: MIRROR[c.operator] }),
  },
  rsi: {
    label: 'RSI',
    defaults: { period: 14, operator: 'below', threshold: 30 },
    text: (c) => `RSI ${c.period} is ${c.operator} ${c.threshold}`,
    problem: (c) => {
      if (!whole(c.period, 2, 100)) return 'Use a period from 2 to 100.'
      return c.threshold > 0 && c.threshold < 100 ? null : 'Use a level between 1 and 99.'
    },
    mirror: (c) => ({ ...c, operator: MIRROR[c.operator], threshold: 100 - c.threshold }),
  },
  time_window: {
    label: 'Time of day',
    defaults: { start: '09:30', end: '11:00' },
    text: (c) => `Between ${span(c)}`,
    problem: noCandleOpens,
  },
  range_time: {
    label: 'Inside a time range',
    defaults: { start: '08:00', end: '08:15' },
    text: (c) => `Price is inside the ${span(c)} range`,
    problem: badRange,
  },
  range_price: {
    label: 'Between two prices',
    defaults: { high: null, low: null },
    text: (c) => `Price is between ${c.low ?? '?'} and ${c.high ?? '?'}`,
    problem: (c) => {
      if (!(c.high > 0) || !(c.low > 0)) return 'Enter both prices.'
      return c.high > c.low ? null : 'The high has to be above the low.'
    },
  },
  break_retest: {
    label: 'Break and retest',
    defaults: { start: '08:00', end: '08:15', reward: 3 },
    text: (c) => `Price breaks the ${span(c)} range and comes back to its middle, for ${c.reward} to 1`,
    problem: (c, seconds) => badRange(c, seconds) ?? (c.reward >= 0.5 && c.reward <= 20 ? null : 'Use a reward from 0.5 to 20.'),
    directional: true, // picks its own side from the breakout, plus its own stop and target
  },
}

export const makeCondition = (type) => ({ id: newId(), type, join: 'AND', ...CONDITIONS[type].defaults })

export const defaultRules = () => ({
  symbol: 'ES=F', timeframe: '5m',
  conditions: [makeCondition('ma_cross'), { ...makeCondition('time_window'), start: '09:30', end: '15:30' }],
  direction: 'BOTH',
  stop: 10, target: 20, contracts: 1, commission: 4,
  startingBalance: 50000,
})

const isDirectional = (c) => !!(CONDITIONS[c.type]?.mirror || CONDITIONS[c.type]?.directional)

/** The rules as they apply to one side. "Both" describes a long setup; its short is the mirror image. */
export function rulesForSide(rules, side) {
  if (rules.direction !== 'BOTH' || side === 'LONG') return rules.conditions
  return rules.conditions.map((c) => CONDITIONS[c.type].mirror?.(c) ?? c)
}

/** Break and retest sets its own stop and target. If nothing can enter without one, the shared ones go unused. */
export const ownExits = (rules) => rules.conditions.length > 0 && !rules.conditions.reduce((able, c, i) => {
  const alone = c.type !== 'break_retest'
  if (i === 0) return alone
  return c.join === 'OR' ? able || alone : able && alone
}, false)

/** Whole ticks, and at least one: a stop of half a tick would sit on the entry itself. */
export const tidyPoints = (points, symbol) => (points > 0 ? Math.max(tickSize(symbol), roundToTick(points, symbol)) : points)
const badPoints = (points, symbol) => !(points >= tickSize(symbol) && points <= 5000)

/** Problems that stop a run: { conditions: { [id]: message }, form: message | null }. */
export function checkRules(rules, seconds) {
  const conditions = {}
  for (const c of rules.conditions) {
    const problem = CONDITIONS[c.type]?.problem(c, seconds)
    if (problem) conditions[c.id] = problem
  }
  let form = null
  if (!rules.conditions.length) form = 'Add at least one rule.'
  else if (rules.direction === 'BOTH' && !rules.conditions.some(isDirectional)) {
    form = 'These rules don’t say which way to trade. Choose long or short, or add a rule with a direction.'
  } else if (rules.conditions.some((c, i) => i > 0 && c.type === 'break_retest' && c.join === 'AND' && rules.conditions.slice(0, i).some((x) => x.type === 'break_retest'))) {
    form = 'Two break and retest rules can’t both be waiting at once. Join them with “or”.'
  } else if (!ownExits(rules) && (badPoints(rules.stop, rules.symbol) || badPoints(rules.target, rules.symbol))) {
    form = `Enter a stop and a target from ${tickSize(rules.symbol)} to 5,000 points.`
  }
  else if (!whole(rules.contracts, 1, 100)) form = 'Enter 1 to 100 contracts.'
  else if (!(rules.commission >= 0)) form = 'Enter commission as zero or more.'
  else if (!(rules.startingBalance >= 100)) form = 'Enter a starting balance of at least $100.'
  return { conditions, form, ok: !form && !Object.keys(conditions).length }
}

/** Accept saved rules only if every part is still something we understand. */
export function restoreRules(saved) {
  const base = defaultRules()
  if (!saved?.conditions?.length || !saved.conditions.every((c) => CONDITIONS[c?.type])) return base
  return { ...base, ...saved }
}
