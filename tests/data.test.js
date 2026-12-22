import { beforeEach, describe, expect, it } from 'vitest'

const memory = new Map()
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) }

const { limitsWithOpen, summarize, makeAccount } = await import('../src/lib/trading/account')
const { cleanAccounts, cleanTrades, ledgerFromLegacy, migratePersisted, normalizeTrade } = await import('../src/store/migrate')
const { default: useStore } = await import('../src/store')
const { default: useDesk } = await import('../src/store/desk')
const { parseYahoo } = await import('../src/lib/feed/candles')
const { etToUnix } = await import('../src/lib/time')
const { withLatest } = await import('../src/lib/feed/live')
const { default: proxy, upstreamUrl } = await import('../api/yahoo')

const prop = makeAccount({ id: 'default-prop', name: 'Prop', type: 'prop', startingBalance: 50000 })
const trade = (id, pnl, date, more) => ({ id, pnl, date, r: Math.sign(pnl), accountId: 'default-prop', ...more })

describe('summarize', () => {
  it('trails the floor from the highest balance, never down', () => {
    const s = summarize(prop, [trade('a', 1500, '2026-12-01T15:00:00Z'), trade('b', -700, '2026-12-02T15:00:00Z')], '2026-12-02')
    expect(s).toMatchObject({ balance: 50800, peak: 51500, drawdown: 700, todayPnl: -700 })
    expect(s.limits).toMatchObject({ floor: 49500, dailyLeft: 300, drawdownLeft: 1300, toTarget: 2200, blown: false })
  })
  it('sorts by time and leaves breakevens out of the win rate', () => {
    const s = summarize(prop, [trade('b', -100, '2026-12-02T15:00:00Z'), trade('c', 0, '2026-12-03T15:00:00Z'), trade('a', 200, '2026-12-01T15:00:00Z')], '2026-12-03')
    expect(s).toMatchObject({ winRate: 50, breakeven: 1, streak: -1, profitFactor: 2 })
    expect(s.equity.map((p) => p.balance)).toEqual([50200, 50100, 50100])
  })
  it('reports limits as reached, not negative', () => {
    const s = summarize(prop, [trade('a', -2500, '2026-12-01T15:00:00Z')], '2026-12-01')
    expect(s.limits).toMatchObject({ blown: true, dailyHit: true, dailyLeft: 0, drawdownLeft: 0 })
  })
  it('keeps a broken limit broken after the money is won back', () => {
    const s = summarize(prop, [trade('a', -2000, '2026-12-01T15:00:00Z'), trade('b', 1500, '2026-12-02T15:00:00Z')], '2026-12-02')
    expect(s.limits).toMatchObject({ blown: true, drawdownLeft: 0, dailyLeft: 0, dailyHit: false })
    const t = summarize(prop, [trade('a', -1000, '2026-12-01T15:00:00Z'), trade('b', 900, '2026-12-01T16:00:00Z')], '2026-12-01')
    expect(t.limits).toMatchObject({ blown: false, dailyHit: true, dailyLeft: 0 })
  })
  it('never offers more for today than is left in all', () => {
    const s = summarize(prop, [trade('a', -900, '2026-12-01T15:00:00Z'), trade('b', -900, '2026-12-02T15:00:00Z')], '2026-12-03')
    expect(s.limits).toMatchObject({ drawdownLeft: 200, dailyLeft: 200 })
  })
  it('counts an open loss against the limits', () => {
    const s = summarize(prop, [trade('a', -200, '2026-12-01T15:00:00Z')], '2026-12-01')
    expect(limitsWithOpen(s, -300)).toMatchObject({ todayPnl: -500, dailyLeft: 500, drawdownLeft: 1500 })
    expect(limitsWithOpen(s, -1400)).toMatchObject({ dailyLeft: 0, drawdownLeft: 400 })
    expect(limitsWithOpen(s, 5000)).toMatchObject({ dailyLeft: 1000, drawdownLeft: 2000 })
  })
  it('has no win rate or profit factor without trades', () => {
    expect(summarize(prop, [], '2026-12-01')).toMatchObject({ winRate: null, profitFactor: null, balance: 50000 })
  })
})

describe('data from earlier versions', () => {
  it('fixes hand-closed losers saved with a positive R', () => {
    expect(normalizeTrade({ id: 'x', pnl: -100, r: 0.4 }).r).toBe(-0.4)
  })
  it('keeps each balance the same after moving to trades', () => {
    const old = {
      account: { startingBalance: 50000, balance: 50700, peakBalance: 51000 },
      paperAccount: { startingBalance: 10000, balance: 10250, trades: [
        { id: '1', pnl: 500, accountType: 'prop', date: '2026-01-02T15:00:00Z' },
        { id: '2', pnl: 250, accountType: 'paper', date: '2026-01-02T16:00:00Z' },
      ] },
    }
    const { accounts, trades } = ledgerFromLegacy(old)
    expect(summarize(accounts[0], trades)).toMatchObject({ balance: 50700, peak: 51000 })
    expect(summarize(accounts[1], trades).balance).toBe(10250)
  })
  it('keeps accounts that were only ever saved on the device, and their highest balance', () => {
    const out = migratePersisted({
      paperAccount: { startingBalance: 10000, balance: 10000, trades: [{ id: '1', pnl: 100, accountType: 'prop', accountId: 'mine', date: '2026-01-02T15:00:00Z' }] },
      namedAccounts: [{ id: 'mine', name: 'Mine', type: 'prop', startingBalance: 25000, balance: 25100, peakBalance: 25900 }, null],
    }, 0)
    expect(out.accounts.find((a) => a.id === 'mine')).toMatchObject({ name: 'Mine', startingBalance: 25000, carry: 0, peakFloor: 25900 })
    expect(out.legacy.namedAccounts).toHaveLength(2)
  })
  it('gives trades on an unknown account a home instead of dropping them', () => {
    const { accounts, trades } = ledgerFromLegacy({ paperAccount: { trades: [{ id: '1', pnl: 5, accountId: 'gone', date: '2026-01-02T15:00:00Z' }] } })
    expect(trades).toHaveLength(1)
    expect(accounts.at(-1)).toMatchObject({ id: 'gone', name: 'Recovered account' })
  })
  it('repairs or drops malformed records', () => {
    expect(cleanTrades([null, 7, { id: 'a', pnl: '12.5', r: '0.5', date: 'nonsense' }, { id: 'a' }])).toMatchObject([{ id: 'a', pnl: 12.5, r: 0.5 }])
    expect(Number.isFinite(Date.parse(cleanTrades([{ id: 'a', date: 'nonsense' }])[0].date))).toBe(true)
    expect([cleanTrades({}), cleanTrades(undefined), cleanAccounts([null])]).toEqual([[], [], []])
    expect(cleanAccounts([{ id: 'x', type: 'prop', startingBalance: '50000', rules: { dailyLoss: 'lots' } }])[0]).toMatchObject({ startingBalance: 50000, rules: { dailyLoss: 1000 } })
  })
  it('survives missing pieces', () => {
    expect(migratePersisted({}, 0).accounts).toHaveLength(2)
    expect(migratePersisted(null, 0)).toBeNull()
  })
})

describe('desk', () => {
  const bar = (time, open, high = open, low = open, close = open) => ({ time, open, high, low, close, volume: 1 })
  beforeEach(() => {
    useStore.setState({ trades: [] })
    useDesk.setState({ order: null, cursor: null, result: null, replay: null, symbol: 'ES=F' })
  })
  const enter = (side = 'LONG') => {
    const now = bar(6000000, 100)
    useDesk.getState().setSide(side, 100)
    useDesk.getState().setType('market', 100)
    useDesk.getState().setTicket({ stop: 5, target: 10, contracts: 1 })
    expect(useDesk.getState().submit({ bar: now, last: 100, source: 'live' })).toBeNull()
    return now
  }
  it('records a finished trade once, however often the same bars arrive', () => {
    const first = enter()
    const candles = [first, bar(6000060, 101, 111, 101, 109)]
    useDesk.getState().tickLive({ candles, source: 'live' })
    useDesk.getState().tickLive({ candles, source: 'live' })
    expect(useStore.getState().trades).toMatchObject([{ pnl: 500, reason: 'target' }])
  })
  it('never judges a real order on simulated prices', () => {
    enter()
    useDesk.getState().tickLive({ candles: [bar(6000060, 50)], source: 'sim' })
    useDesk.getState().tickLive({ candles: [bar(6000060, 50)], source: 'live', contract: 'ESM27.CME' })
    expect(useDesk.getState().order.status).toBe('open')
  })
  it('does nothing while prices can’t be trusted', () => {
    enter()
    const desk = useDesk.getState()
    const late = { last: 200, bar: bar(6000060, 200), blocked: 'Prices have stopped updating.' }
    expect(desk.closePosition(late)).toMatch(/stopped/)
    expect(desk.amend({ sl: 96 }, late)).toMatch(/stopped/)
    expect(useDesk.getState().order).toMatchObject({ status: 'open', sl: 95 })
    useDesk.setState({ order: null })
    desk.setSide('LONG', 100)
    expect(desk.submit(late)).toMatch(/stopped/)
  })
  const pending = (patch) => {
    useDesk.getState().clearTicket()
    useDesk.getState().setSide('LONG', 100)
    useDesk.getState().setType('limit', 100)
    useDesk.getState().setTicket({ entry: 95, stop: 5, target: 10, contracts: 1, ...patch })
    expect(useDesk.getState().submit({ bar: bar(6000000, 100), last: 100 })).toBeNull()
  }
  it('measures the stop from where a limit through the market really fills', () => {
    pending({ entry: 115 })
    expect(useDesk.getState().order).toMatchObject({ status: 'open', entry: 100, sl: 95, tp: 110 })
  })
  it('carries the stop and target with a moved entry, and fills once it reaches the market', () => {
    pending()
    const quote = { last: 100, bar: bar(6000000, 100) }
    expect(useDesk.getState().amend({ entry: 90 }, quote)).toBeNull()
    expect(useDesk.getState().order).toMatchObject({ status: 'working', entry: 90, sl: 85, tp: 100 })
    expect(useDesk.getState().amend({ entry: 102 }, quote)).toBeNull()
    expect(useDesk.getState().order).toMatchObject({ status: 'open', entry: 100, sl: 95 })
  })
  it('never rewrites the entry of a trade that has filled', () => {
    enter()
    useDesk.getState().amend({ entry: 90 }, { last: 100, bar: bar(6000000, 100) })
    expect(useDesk.getState().order).toMatchObject({ entry: 100, sl: 95 })
  })
  it('refuses a trail that rounds to nothing, and forgets a trail once the stop is placed by hand', () => {
    enter()
    const quote = { last: 100, bar: bar(6000000, 100) }
    expect(useDesk.getState().amend({ trail: 0.1 }, quote)).toMatch(/at least 0.25/)
    useDesk.setState((s) => ({ order: { ...s.order, trailed: true } }))
    useDesk.getState().amend({ sl: 96 }, quote)
    expect(useDesk.getState().order.trailed).toBe(false)
  })
  it('limits shares to four times the balance', () => {
    useDesk.getState().setSymbol('AAPL')
    useDesk.getState().setSide('LONG', 200)
    useDesk.getState().setTicket({ contracts: 1001 })
    expect(useDesk.getState().submit({ bar: bar(60, 200), last: 200 })).toMatch(/1000 shares at most/)
  })
  it('comes back to the same moment after trying a bigger candle', () => {
    const run = (n, step) => Array.from({ length: n }, (_, i) => bar(6000000 + i * step, 100))
    const desk = useDesk.getState()
    useDesk.setState({ timeframe: '1m' })
    desk.startReplay({ candles: run(600, 60), source: 'yahoo', contract: 'x' }, 100)
    desk.setTimeframe('4h')
    desk.resumeReplay({ candles: run(5, 14400), source: 'yahoo', contract: 'x' })
    desk.setTimeframe('1m')
    desk.resumeReplay({ candles: run(600, 60), source: 'yahoo', contract: 'x' })
    expect(useDesk.getState().replay.index).toBe(100)
  })
  it('refuses more contracts than the account may hold', () => {
    useDesk.getState().setSide('LONG', 100)
    useDesk.getState().setTicket({ contracts: 9 })
    expect(useDesk.getState().submit({ bar: bar(60, 100), last: 100 })).toMatch(/3 contracts at most/)
  })
})

describe('withLatest', () => {
  const m = (time, close) => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 })
  it('extends the forming candle and opens the next one', () => {
    const out = withLatest([m(600, 10)], [m(600, 10), m(660, 15), m(900, 20)], 300)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ time: 600, high: 16, close: 15 })
    expect(out[1]).toMatchObject({ time: 900, close: 20 })
  })
})

describe('daily candles', () => {
  const payload = (rows) => ({ chart: { result: [{ timestamp: rows.map((r) => r[0]), indicators: { quote: [{ open: rows.map((r) => r[1]), high: rows.map((r) => r[1]), low: rows.map((r) => r[1]), close: rows.map((r) => r[1]), volume: rows.map(() => 1) }] } }] } })
  const at = (day, m) => etToUnix(day, m)
  it('follow the live price even when Yahoo stamps today with its last trade', () => {
    const daily = parseYahoo(payload([[at('2026-12-21', 0), 90], [at('2026-12-22', 620), 100]]), 86400)
    const minute = { time: at('2026-12-22', 629), open: 120, high: 121, low: 119, close: 120, volume: 1 }
    expect(withLatest(daily, [minute], 86400).at(-1)).toMatchObject({ close: 120, high: 121 })
  })
  it('keep an evening bar apart from the day that has just ended', () => {
    expect(parseYahoo(payload([[at('2026-12-22', 0), 100], [at('2026-12-22', 1140), 105]]), 86400)).toHaveLength(2)
  })
})

describe('price proxy', () => {
  it('passes chart requests on and refuses anything else', () => {
    const query = '?interval=1m&range=5d'
    expect(upstreamUrl(`/api/yahoo/v8/finance/chart/ES%3DF${query}`)).toMatch(/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/ES%3DF\?interval=1m&range=5d$/)
    for (const bad of ['/api/yahoo/v7/finance/quote', `/api/yahoo/v8/finance/chart/..%2F..%2Fx${query}`, '/api/yahoo/v8/finance/chart/ES=F?interval=1s&range=5d', `/api/yahoo//${query}`, `/api/yahoo/%zz${query}`]) {
      expect(upstreamUrl(bad), bad).toBeNull()
    }
  })
  it('can only ever call Yahoo', () => {
    expect(upstreamUrl('/api/yahoo//evil.com/v8/finance/chart/ES=F?interval=1m&range=5d')).toMatch(/^https:\/\/query1\.finance\.yahoo\.com\//)
  })
  it('answers 400 without calling Yahoo', async () => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, end(b) { this.body = b } }
    await proxy({ method: 'GET', url: '/api/yahoo/nope' }, res)
    expect(res.statusCode).toBe(400)
    expect(res.headers['Cache-Control']).toBe('no-store')
  })
})
