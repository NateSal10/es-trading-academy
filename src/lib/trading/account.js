import { tradingDay, tradingDayOf } from '../time'
import { newId } from '../id'

export const PROP_50K = { dailyLoss: 1000, maxDrawdown: 2000, profitTarget: 3000, maxContracts: 3 }
export const PAPER_MAX_CONTRACTS = 10
export const CONSISTENCY = 0.4
export const GRADES = ['A+', 'A', 'B', 'C']

/** Alpha Futures Zero limits, scaled from the 50K account. */
export function propRules(startingBalance) {
  const scale = startingBalance / 50000
  return {
    dailyLoss: Math.round(PROP_50K.dailyLoss * scale),
    maxDrawdown: Math.round(PROP_50K.maxDrawdown * scale),
    profitTarget: Math.round(PROP_50K.profitTarget * scale),
    maxContracts: Math.max(1, Math.round(PROP_50K.maxContracts * scale)),
  }
}

export function makeAccount({ id = newId(), name, type, startingBalance, rules }) {
  return {
    id, name, type, startingBalance,
    rules: type === 'prop' ? { ...propRules(startingBalance), ...rules } : null,
    carry: 0,       // money earned before trades were stored one by one
    peakFloor: 0,   // highest balance recorded before that
    resetAt: null,
  }
}

export const defaultAccounts = () => [
  makeAccount({ id: 'default-prop', name: 'Prop 50K', type: 'prop', startingBalance: 50000 }),
  makeAccount({ id: 'default-paper', name: 'Paper', type: 'paper', startingBalance: 10000 }),
]

export const isDefaultAccount = (id) => id === 'default-prop' || id === 'default-paper'
export const maxContracts = (account) => account?.rules?.maxContracts ?? PAPER_MAX_CONTRACTS

const cents = (n) => Math.round(n * 100) / 100

/** Trades belonging to an account, oldest first. */
export function tradesFor(account, trades) {
  return trades
    .filter((t) => t.accountId === account.id)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/**
 * Everything the app shows about an account, worked out from its trades. Balances are never stored,
 * so the dashboard, the ticket and the account list can't disagree.
 */
export function summarize(account, allTrades, today = tradingDay(Date.now() / 1000)) {
  const trades = tradesFor(account, allTrades)
  const start = cents(account.startingBalance + (account.carry || 0))
  let balance = start
  let peak = Math.max(account.startingBalance, account.peakFloor || 0, start)
  let grossProfit = 0
  let grossLoss = 0
  let wins = 0
  let losses = 0
  let rTotal = 0
  let rCount = 0
  const daily = {}
  const equity = []

  for (const t of trades) {
    const pnl = Number(t.pnl) || 0
    balance = cents(balance + pnl)
    peak = Math.max(peak, balance)
    if (pnl > 0) { wins++; grossProfit += pnl } else if (pnl < 0) { losses++; grossLoss -= pnl }
    if (Number.isFinite(t.r)) { rTotal += t.r; rCount++ }
    const day = tradingDayOf(t.date)
    if (day) daily[day] = cents((daily[day] || 0) + pnl)
    equity.push({ date: t.date, balance, pnl, peak })
  }

  let streak = 0
  for (let i = trades.length - 1; i >= 0; i--) {
    const s = Math.sign(trades[i].pnl)
    if (s === 0) continue
    if (streak === 0 || Math.sign(streak) === s) streak += s
    else break
  }

  const dayValues = Object.values(daily)
  const net = cents(balance - account.startingBalance)
  const todayPnl = daily[today] || 0
  const drawdown = cents(peak - balance)
  const bestDay = dayValues.length ? Math.max(...dayValues) : 0
  const rules = account.rules
  const decided = wins + losses

  return {
    account, trades, daily, equity, today,
    start, balance, peak, net, todayPnl, drawdown,
    todayTrades: trades.filter((t) => tradingDayOf(t.date) === today),
    wins, losses, breakeven: trades.length - decided,
    winRate: decided ? (wins / decided) * 100 : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    averageR: rCount ? rTotal / rCount : null,
    averageWin: wins ? grossProfit / wins : null,
    averageLoss: losses ? -grossLoss / losses : null,
    expectancy: trades.length ? (grossProfit - grossLoss) / trades.length : null,
    streak, bestDay,
    worstDay: dayValues.length ? Math.min(...dayValues) : 0,
    tradingDays: dayValues.length,
    limits: rules && {
      dailyUsed: Math.max(0, -todayPnl),
      dailyLeft: Math.max(0, cents(rules.dailyLoss + Math.min(0, todayPnl))),
      drawdownLeft: Math.max(0, cents(rules.maxDrawdown - drawdown)),
      floor: cents(peak - rules.maxDrawdown),
      target: account.startingBalance + rules.profitTarget,
      toTarget: Math.max(0, cents(rules.profitTarget - net)),
      passed: net >= rules.profitTarget,
      blown: drawdown >= rules.maxDrawdown,
      dailyHit: -todayPnl >= rules.dailyLoss,
      bestDayShare: net > 0 ? (bestDay / net) * 100 : null,
    },
  }
}
