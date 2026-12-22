import { describe, expect, it } from 'vitest'
import {
  advance, advanceAll, barsSince, closeTrade, checkOrder, cursorAt, expectedFill, placeOrder, validateExits, validateOrder,
} from '../src/lib/trading/engine'

const bar = (open, high, low, close, time = 100) => ({ time, open, high, low, close })
const make = (patch) => {
  const side = patch.side ?? 'LONG'
  const d = side === 'LONG' ? 1 : -1
  const entry = patch.entry ?? 5000
  return { symbol: 'ES=F', side, type: 'limit', contracts: 1, entry, sl: entry - 10 * d, tp: entry + 20 * d, trail: null, trigger: null, mode: 'replay', accountId: 'a', ...patch }
}
const place = (patch, last = 5000) => placeOrder(make(patch), last, 50)

describe('market orders', () => {
  it('fill at the last price and carry the stop and target distance with them', () => {
    const o = place({ type: 'market', entry: 5000 }, 5001.25)
    expect(o).toMatchObject({ status: 'open', entry: 5001.25, sl: 4991.25, tp: 5021.25, filledAt: 50 })
  })
})

describe('where an order should fill', () => {
  it.each([
    [{ type: 'limit', entry: 5015 }, 5000],
    [{ type: 'limit', entry: 4990 }, 4990],
    [{ type: 'limit', side: 'SHORT', entry: 4980 }, 5000],
    [{ type: 'stop', entry: 5010 }, 5010],
    [{ type: 'stop_limit', trigger: 5005, entry: 5020 }, 5005],
    [{ type: 'stop_limit', trigger: 5005, entry: 5002 }, 5002],
  ])('%o', (patch, price) => expect(expectedFill(make(patch), 5000)).toBe(price))
})

describe('exits', () => {
  const long = () => place({ type: 'market' })
  const short = () => place({ type: 'market', side: 'SHORT' })

  it.each([
    ['long target', long, bar(5005, 5021, 5004, 5018), 5020, 1000, 2, 'target'],
    ['long stop', long, bar(4995, 4996, 4989, 4992), 4990, -500, -1, 'stop'],
    ['short target', short, bar(4990, 4992, 4979, 4985), 4980, 1000, 2, 'target'],
    ['short stop', short, bar(5005, 5011, 5004, 5006), 5010, -500, -1, 'stop'],
  ])('%s', (_, order, b, exit, pnl, r, reason) => {
    const { order: left, trade } = advance(order(), b)
    expect(left).toBeNull()
    expect(trade).toMatchObject({ exit, pnl, r, reason, closedAt: 100 })
  })

  it('assumes the stop went first when one bar touches both', () => {
    expect(advance(long(), bar(5000, 5025, 4985, 5010)).trade.reason).toBe('stop')
    expect(advance(short(), bar(5000, 5015, 4975, 4990)).trade.reason).toBe('stop')
  })
  it('fills at the open when price gaps through the stop or the target', () => {
    expect(advance(long(), bar(4980, 4985, 4975, 4982)).trade).toMatchObject({ exit: 4980, pnl: -1000, r: -2 })
    expect(advance(long(), bar(5030, 5035, 5025, 5031)).trade).toMatchObject({ exit: 5030, pnl: 1500, reason: 'target' })
  })
  it('does nothing while price stays inside the bracket', () => {
    const o = long()
    expect(advance(o, bar(5000, 5019.75, 4990.25, 5005))).toEqual({ order: o, trade: null })
  })
  it('multiplies by contracts and contract size', () => {
    const o = place({ type: 'market', symbol: 'NQ=F', contracts: 3 })
    expect(advance(o, bar(5005, 5025, 5004, 5020)).trade.pnl).toBe(1200)
    const m = place({ type: 'market', symbol: 'MES=F', contracts: 2 })
    expect(advance(m, bar(4995, 4996, 4980, 4990)).trade.pnl).toBe(-100)
  })
})

describe('closing by hand', () => {
  it('keeps the sign of a loss in both dollars and R', () => {
    const trade = closeTrade(place({ type: 'market' }), 4995, 'manual', 99)
    expect(trade).toMatchObject({ pnl: -250, r: -0.5, reason: 'manual' })
  })
  it('measures R against the stop the trade started with', () => {
    const o = { ...place({ type: 'market' }), sl: 5002 }
    expect(closeTrade(o, 5005, 'manual', 99).r).toBe(0.5)
  })
})

describe('limit orders', () => {
  it('wait below the market for a buy and fill when touched', () => {
    const o = place({ entry: 4995, sl: 4985, tp: 5015 })
    expect(o.status).toBe('working')
    expect(advance(o, bar(5000, 5002, 4996, 5001)).order.status).toBe('working')
    expect(advance(o, bar(5000, 5002, 4994, 4996)).order).toMatchObject({ status: 'open', entry: 4995 })
  })
  it('fill immediately when already better than the market', () => {
    expect(place({ entry: 5005 }, 5000)).toMatchObject({ status: 'open', entry: 5000 })
    expect(place({ side: 'SHORT', entry: 4995 }, 5000)).toMatchObject({ status: 'open', entry: 5000 })
  })
  it('get the better price on a gap', () => {
    expect(advance(place({ entry: 4995 }), bar(4992, 4996, 4991, 4993)).order.entry).toBe(4992)
  })
  it('do not claim a target that may have traded before the fill', () => {
    const o = place({ entry: 4995, sl: 4985, tp: 5001 })
    const { order, trade } = advance(o, bar(5000, 5003, 4994, 4997))
    expect(trade).toBeNull()
    expect(order.status).toBe('open')
  })
  it('do take a target the bar closed beyond, and a stop hit after the fill', () => {
    const o = place({ entry: 4995, sl: 4985, tp: 5001 })
    expect(advance(o, bar(5000, 5003, 4994, 5002)).trade.reason).toBe('target')
    expect(advance(o, bar(5000, 5003, 4984, 4990)).trade.reason).toBe('stop')
  })
  it('work the same way for shorts', () => {
    const o = place({ side: 'SHORT', entry: 5005, sl: 5015, tp: 4985 })
    expect(o.status).toBe('working')
    expect(advance(o, bar(5000, 5004, 4980, 4990)).order.status).toBe('working')
    expect(advance(o, bar(5000, 5006, 4999, 5003)).order).toMatchObject({ status: 'open', entry: 5005 })
  })
})

describe('stop orders', () => {
  it('fill on the breakout, or at the open on a gap', () => {
    const o = place({ type: 'stop', entry: 5005 })
    expect(advance(o, bar(5000, 5004, 4990, 5001)).order.status).toBe('working')
    expect(advance(o, bar(5000, 5006, 4999, 5005)).order).toMatchObject({ status: 'open', entry: 5005 })
    expect(advance(o, bar(5008, 5010, 5007, 5009)).order.entry).toBe(5008)
  })
  it('assume the worse order of events when one bar covers the entry and the stop', () => {
    const o = place({ type: 'stop', entry: 5005, sl: 4995, tp: 5025 })
    expect(advance(o, bar(5000, 5030, 4980, 5001)).trade).toMatchObject({ reason: 'stop', pnl: -500 })
    // Here the low is simply where the bar opened, before the breakout.
    expect(advance(o, bar(4994, 5010, 4993, 5008))).toMatchObject({ trade: null, order: { status: 'open', entry: 5005 } })
    expect(advance(o, bar(5000, 5006, 4990, 4994)).trade.reason).toBe('stop')
  })
  it('work the same way for shorts', () => {
    const o = place({ side: 'SHORT', type: 'stop', entry: 4995 })
    expect(advance(o, bar(5000, 5001, 4994, 4995)).order).toMatchObject({ status: 'open', entry: 4995 })
  })
})

describe('stop-limit orders', () => {
  const pullback = () => place({ type: 'stop_limit', trigger: 5010, entry: 5005, sl: 4995, tp: 5025 })
  it('remember the trigger and fill on a later pullback', () => {
    const first = advance(pullback(), bar(5000, 5011, 4999, 5009)).order
    expect(first).toMatchObject({ status: 'working', triggered: true })
    expect(advance(first, bar(5009, 5012, 5004, 5008)).order).toMatchObject({ status: 'open', entry: 5005 })
  })
  it('do not fill at the limit before the trigger trades', () => {
    expect(advance(pullback(), bar(5000, 5009, 4999, 5006)).order).toMatchObject({ status: 'working', triggered: false })
  })
  it('fill at the trigger when the limit allows it', () => {
    const o = place({ type: 'stop_limit', trigger: 5005, entry: 5006, sl: 4996, tp: 5026 })
    expect(advance(o, bar(5000, 5007, 4999, 5006)).order).toMatchObject({ status: 'open', entry: 5005 })
  })
  it('assume the worse when one bar covers the trigger, the limit and the stop', () => {
    expect(advance(pullback(), bar(5000, 5011, 4993, 5006)).trade).toMatchObject({ entry: 5005, exit: 4995, reason: 'stop', pnl: -500 })
    const short = place({ side: 'SHORT', type: 'stop_limit', trigger: 4990, entry: 4995, sl: 5005, tp: 4975 })
    expect(advance(short, bar(5000, 5007, 4989, 4994)).trade).toMatchObject({ entry: 4995, exit: 5005, reason: 'stop', pnl: -500 })
    // Opening beyond the stop and climbing from there isn't a loss: the low came first.
    expect(advance(pullback(), bar(4994, 5011, 4993, 5008))).toMatchObject({ trade: null, order: { status: 'working', triggered: true } })
  })
  it('are left behind by a gap past the limit', () => {
    const o = place({ type: 'stop_limit', trigger: 5005, entry: 5006, sl: 4996, tp: 5026 })
    expect(advance(o, bar(5010, 5012, 5009, 5011)).order).toMatchObject({ status: 'working', triggered: true })
  })
})

describe('trailing stops', () => {
  it('ratchet up behind the high, never back down, and report as a trail', () => {
    let o = place({ type: 'market', trail: 5, tp: 5100 })
    o = advance(o, bar(5000, 5010, 4999, 5008)).order
    expect(o.sl).toBe(5005)
    o = advance(o, bar(5008, 5009, 5006, 5007)).order
    expect(o.sl).toBe(5005)
    expect(advance(o, bar(5007, 5008, 5004, 5005)).trade).toMatchObject({ exit: 5005, pnl: 250, r: 0.5, reason: 'trail' })
  })
  it('do not use a bar’s own high against its low, unless it closed back through', () => {
    const o = place({ type: 'market', trail: 5, tp: 5100 })
    expect(advance(o, bar(5000, 5020, 4999, 5018)).trade).toBeNull()
    expect(advance(o, bar(5000, 5020, 4999, 5010)).trade).toMatchObject({ exit: 5015, reason: 'trail' })
  })
  it('trail shorts downward', () => {
    const o = place({ type: 'market', side: 'SHORT', trail: 5, tp: 4900 })
    expect(advance(o, bar(5000, 5001, 4990, 4992)).order.sl).toBe(4995)
  })
})

describe('many bars at once', () => {
  it('stops at the bar that ends the trade', () => {
    const o = place({ type: 'market' })
    const bars = [bar(5000, 5005, 4999, 5004, 1), bar(5004, 5006, 4989, 4990, 2), bar(4990, 5050, 4990, 5040, 3)]
    expect(advanceAll(o, bars)).toMatchObject({ used: 2, trade: { reason: 'stop', closedAt: 2 } })
  })
})

describe('live bars', () => {
  it('only count prices that traded after the order went in', () => {
    const cursor = cursorAt(bar(5000, 5030, 4980, 5000, 100))
    expect(barsSince(cursor, [bar(5000, 5030, 4980, 5000, 100)])).toEqual([])
    expect(barsSince(cursor, [bar(5000, 5030, 4980, 5003, 100)])).toEqual([bar(5000, 5003, 5000, 5003, 100)])
    expect(barsSince(cursor, [bar(5000, 5031, 4980, 5003, 100)])).toEqual([bar(5000, 5031, 5000, 5003, 100)])
  })
  it('include every bar missed while away', () => {
    const cursor = cursorAt(bar(1, 1, 1, 1, 100))
    expect(barsSince(cursor, [bar(9, 9, 9, 9, 40), bar(1, 1, 1, 1, 100), bar(1, 2, 1, 2, 160), bar(2, 3, 2, 3, 220)]).map((b) => b.time)).toEqual([160, 220])
  })
})

describe('validation', () => {
  it.each([
    [{ sl: 5001 }, /below 5,000.00/],
    [{ tp: 4999 }, /above 5,000.00/],
    [{ side: 'SHORT', sl: 4999, tp: 4980 }, /above 5,000.00/],
    [{ type: 'stop', entry: 4990, sl: 4980, tp: 5010 }, /buy stop has to be above/],
    [{ type: 'stop_limit', trigger: 4990 }, /trigger has to be above/],
    [{ contracts: 0 }, /whole number/],
    [{ contracts: 1.5 }, /whole number/],
    [{ trail: NaN }, /Trail by/],
    [{ trail: 0.1 }, /at least 0.25/],
    [{ entry: 5015, sl: 5005, tp: 5035 }, /below 5,000.00/],
    [{ sl: NaN }, /stop loss/],
  ])('%o', (patch, message) => expect(validateOrder(make(patch), 5000)).toMatch(message))
  it('names the field at fault', () => expect(checkOrder(make({ contracts: 0 }), 5000).field).toBe('contracts'))
  it('accepts a good order', () => expect(validateOrder(make({ entry: 4995, sl: 4985, tp: 5015 }), 5000)).toBeNull())
  it('lets an open stop lock in profit but not cross the market', () => {
    const o = place({ type: 'market' })
    expect(validateExits(o, { sl: 5005 }, 5010)).toBeNull()
    expect(validateExits(o, { sl: 5011 }, 5010)).toMatch(/below/)
    expect(validateExits(o, { tp: 5009 }, 5010)).toMatch(/above/)
  })
})
