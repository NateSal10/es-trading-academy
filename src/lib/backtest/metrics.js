const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0)
const cents = (n) => Math.round(n * 100) / 100

function longestRun(trades, test) {
  let best = 0
  let run = 0
  for (const t of trades) {
    run = test(t) ? run + 1 : 0
    best = Math.max(best, run)
  }
  return best
}

export function measure(trades, equity, clock, startingBalance) {
  const wins = trades.filter((t) => t.pnl > 0)
  const losses = trades.filter((t) => t.pnl < 0)
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0)
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0)
  const net = cents(grossProfit - grossLoss)

  let peak = startingBalance
  let maxDrawdown = 0
  let maxDrawdownPct = 0
  const byDay = new Map()
  equity.forEach((p, i) => {
    peak = Math.max(peak, p.balance)
    if (peak - p.balance > maxDrawdown) {
      maxDrawdown = peak - p.balance
      maxDrawdownPct = (maxDrawdown / peak) * 100
    }
    byDay.set(clock[i].day, p.balance)
  })

  // Sharpe from each trading day's profit as a share of the starting balance, flat days included.
  let previous = startingBalance
  const daily = [...byDay.values()].map((balance) => {
    const r = (balance - previous) / startingBalance
    previous = balance
    return r
  })
  const average = mean(daily)
  const spread = daily.length > 1 ? Math.sqrt(daily.reduce((s, r) => s + (r - average) ** 2, 0) / (daily.length - 1)) : 0

  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    net,
    winRate: wins.length + losses.length ? (wins.length / (wins.length + losses.length)) * 100 : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    expectancy: trades.length ? cents(net / trades.length) : null,
    averageWin: wins.length ? cents(grossProfit / wins.length) : null,
    averageLoss: losses.length ? cents(-grossLoss / losses.length) : null,
    averageR: trades.length ? mean(trades.map((t) => t.r)) : null,
    best: trades.length ? Math.max(...trades.map((t) => t.pnl)) : null,
    worst: trades.length ? Math.min(...trades.map((t) => t.pnl)) : null,
    maxDrawdown: cents(maxDrawdown),
    maxDrawdownPct,
    winStreak: longestRun(trades, (t) => t.pnl > 0),
    lossStreak: longestRun(trades, (t) => t.pnl < 0),
    averageBars: trades.length ? mean(trades.map((t) => t.bars)) : null,
    sharpe: daily.length >= 5 && spread > 0 ? (average / spread) * Math.sqrt(252) : null,
    days: byDay.size,
  }
}
