import { beforeEach, describe, expect, it } from 'vitest'

const memory = new Map()
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: (k) => memory.delete(k) }

const { summarize, makeAccount } = await import('../src/lib/trading/account')
const { ledgerFromLegacy, migratePersisted, normalizeTrade } = await import('../src/store/migrate')
const { default: useStore, mergeUnsaved } = await import('../src/store')
const { default: useDesk } = await import('../src/store/desk')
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
  it('survives missing pieces', () => {
    expect(migratePersisted({}, 0).accounts).toHaveLength(2)
    expect(migratePersisted(null, 0)).toBeNull()
  })
})

describe('merging unsaved work', () => {
  const accounts = [prop]
  it('keeps new trades from both sides', () => {
    const out = mergeUnsaved({ accounts, trades: [trade('a', 1, 'x')] }, { accounts, trades: [trade('b', 1, 'y')] }, { ledger: 1 })
    expect(out.trades.map((t) => t.id).sort()).toEqual(['a', 'b'])
  })
  it('does not bring trades back after a reset', () => {
    const reset = [{ ...prop, resetAt: '2026-12-05T00:00:00Z' }]
    const out = mergeUnsaved({ accounts: reset, trades: [] }, { accounts, trades: [trade('old', 1, '2026-12-01T00:00:00Z')] }, { ledger: 1, settings: 1 })
    expect(out.trades).toEqual([])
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
    expect(useDesk.getState().order.status).toBe('open')
  })
  it('refuses more contracts than the account may hold', () => {
    useDesk.getState().setSide('LONG', 100)
    useDesk.getState().setTicket({ contracts: 9 })
    expect(useDesk.getState().submit({ bar: bar(60, 100), last: 100 })).toMatch(/3 at most/)
  })
})

describe('withLatest', () => {
  const m = (time, close) => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 })
  it('extends the forming candle and opens the next one', () => {
    const out = withLatest([m(600, 10)], [m(600, 10), m(660, 15), m(900, 20)], 300, true)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ time: 600, high: 16, close: 15 })
    expect(out[1]).toMatchObject({ time: 900, close: 20 })
  })
})

describe('price proxy', () => {
  it('passes chart requests on and refuses anything else', () => {
    const query = '?interval=1m&range=5d'
    expect(upstreamUrl(`/api/yahoo/v8/finance/chart/ES%3DF${query}`)).toMatch(/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/ES%3DF\?interval=1m&range=5d$/)
    for (const bad of ['/api/yahoo/v7/finance/quote', `/api/yahoo/v8/finance/chart/..%2F..%2Fx${query}`, '/api/yahoo/v8/finance/chart/ES=F?interval=1s&range=5d', `/api/yahoo/%zz${query}`]) {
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
