import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adopt, mergeRemote, note, noPending, settle } from '../src/store/merge'
import { cleanTrades, ledgerFromLegacy } from '../src/store/migrate'

const account = (patch) => ({ id: 'default-prop', name: 'Prop', type: 'prop', startingBalance: 50000, resetAt: null, ...patch })
const trade = (id, date, patch) => ({ id, date, savedAt: date, pnl: 100, accountId: 'default-prop', ...patch })
const side = (accounts, trades) => ({ accounts, trades, drawings: [] })
const ids = (list) => list.map((t) => t.id)
const MON = '2026-12-21T15:00:00.000Z'
const TUE = '2026-12-22T15:00:00.000Z'
const WED = '2026-12-23T15:00:00.000Z'

describe('meeting the cloud’s copy', () => {
  it('keeps trades and the new size when a device that missed a reset renames the account', () => {
    const ours = side([account({ name: 'Mine' })], [trade('before', MON)])
    const theirs = side([account({ resetAt: TUE, startingBalance: 100000 })], [trade('after', WED)])
    const { data } = mergeRemote(ours, theirs, note(noPending(), { accounts: ['default-prop'] }))
    expect(data.accounts[0]).toMatchObject({ name: 'Mine', startingBalance: 100000, resetAt: TUE })
    expect(ids(data.trades)).toEqual(['after'])
  })
  it('a reset that was made offline only clears what came before it', () => {
    const ours = side([account({ resetAt: TUE })], [])
    const theirs = side([account()], [trade('before', MON), trade('after', WED)])
    const { data } = mergeRemote(ours, theirs, note(noPending(), { accounts: ['default-prop'], trades: [] }))
    expect(ids(data.trades)).toEqual(['after'])
  })
  it('an unsaved trade from before someone else’s reset goes with the rest', () => {
    const ours = side([account()], [trade('before', MON), trade('after', WED)])
    const { data } = mergeRemote(ours, side([account({ resetAt: TUE })], []), note(noPending(), { trades: ['before', 'after'] }))
    expect(ids(data.trades)).toEqual(['after'])
  })
  it('goes by when a trade was saved, since prices run ten minutes behind', () => {
    const late = trade('t', '2026-12-22T14:55:00.000Z', { savedAt: '2026-12-22T15:05:00.000Z' })
    const { data } = mergeRemote(side([account({ resetAt: TUE })], [late]), side([account()], []), note(noPending(), { accounts: ['default-prop'], trades: ['t'] }))
    expect(ids(data.trades)).toEqual(['t'])
  })
  it('a reset holds even while the cloud still lists trades from before it', () => {
    const reset = side([account({ resetAt: TUE })], [])
    const { data } = mergeRemote(reset, side([account({ resetAt: TUE })], [trade('before', MON), trade('after', WED)]), noPending())
    expect(ids(data.trades)).toEqual(['after'])
  })
  it('a stand-in for an unknown account gives way to the real one', () => {
    const real = account({ id: 'x', name: 'Big account', startingBalance: 150000 })
    const ours = side([account(), account({ id: 'x', name: 'Recovered account', recovered: true })], [])
    const { data } = mergeRemote(ours, side([account(), real], []), note(noPending(), { accounts: ['default-prop', 'x'] }))
    expect(data.accounts[1]).toEqual(real)
  })
  it('deleting an account takes its trades along', () => {
    const { data } = mergeRemote(side([account()], []), side([account(), account({ id: 'x' })], [trade('t', MON, { accountId: 'x' })]), note(noPending(), { accounts: ['x'] }))
    expect([ids(data.accounts), data.trades]).toEqual([['default-prop'], []])
  })
})

describe('open tabs', () => {
  it('take over each other’s unsaved work, but not what they have already saved', () => {
    const theirs = side([account()], [trade('t', MON)])
    const pending = note(noPending(), { trades: ['t'] })
    expect(ids(adopt(side([account()], []), noPending(), theirs, pending, noPending()).data.trades)).toEqual(['t'])
    expect(adopt(side([account()], []), noPending(), theirs, pending, settle(null, pending))).toBeNull()
    const again = note(pending, { trades: ['t'] })
    expect(adopt(side([account()], []), noPending(), theirs, again, settle(null, pending))).not.toBeNull()
  })
  it('forget what was saved after a day', () => {
    const old = { trades: { a: Date.now() - 2 * 86400000, b: Date.now() } }
    expect(Object.keys(settle(old, null).trades)).toEqual(['b'])
  })
})

describe('trades saved by an earlier version', () => {
  it('get the same id every time they are read when they had none, without merging twins', () => {
    const list = [{ pnl: 5, date: MON }, { pnl: 5, date: MON }, { id: 7, pnl: 1, date: MON }]
    expect(ids(cleanTrades(list))).toEqual(ids(cleanTrades(list)))
    expect(new Set(ids(cleanTrades(list))).size).toBe(3)
    expect(cleanTrades(list)[2].id).toBe('7')
  })
  it('are counted by type, and the current version’s by account, when both are in one list', () => {
    const { accounts, trades } = ledgerFromLegacy({
      account: { startingBalance: 50000, balance: 51300 },
      paperAccount: { startingBalance: 10000, balance: 10500, trades: [
        { id: 'a', pnl: 300, accountType: 'prop', accountId: 'custom', date: MON },
        { id: 'b', pnl: 1000, accountId: 'default-prop', date: TUE },
        { id: 'c', pnl: 500, accountId: 'default-paper', date: TUE },
      ] },
    })
    expect(accounts.slice(0, 2).map((a) => a.carry)).toEqual([0, 0])
    expect(accounts[2]).toMatchObject({ id: 'custom', recovered: true })
    expect(trades.every((t) => !('accountType' in t))).toBe(true)
  })
})

describe('saving rows', () => {
  let rows, order, pushRemote
  beforeEach(async () => {
    rows = { user_settings: 'v1', paper_accounts: 'v1' }
    order = []
    const run = (table, how, seen) => ({
      select: () => ({ abortSignal: async () => {
        order.push(`${how} ${table}`)
        if (how === 'insert') return rows[table] ? { error: { code: '23505' } } : { data: [{}], error: null }
        return { data: rows[table] === seen ? [{}] : [], error: null }
      } }),
    })
    vi.resetModules()
    vi.doMock('../src/lib/supabase', () => ({ supabase: { from: (table) => ({
      insert: () => run(table, 'insert'),
      update: () => ({ eq: () => ({ eq: (_, seen) => run(table, 'update', seen), is: () => run(table, 'update', null) }) }),
      upsert: () => ({ abortSignal: async () => { order.push(`upsert ${table}`); return { error: null } } }),
    }) } }))
    ;({ pushRemote } = await import('../src/store/sync'))
  })
  const state = { accounts: [account(), account({ id: 'default-paper', type: 'paper' })], trades: [], drawings: [] }
  const push = (options) => pushRemote('u', state, { settings: true, ledger: true, seen: { ...rows }, ...options })

  it('writes only over the version it read', async () => {
    expect(await push()).toEqual({ settings: 'saved', trades: 'saved' })
    expect(await push({ seen: { user_settings: 'v1', paper_accounts: 'v0' } })).toEqual({ settings: 'saved', trades: 'changed' })
    expect(await push({ settings: false, seen: { paper_accounts: undefined } })).toEqual({ settings: 'saved', trades: 'changed' })
  })
  it('puts the account list down before the trades the first time', async () => {
    rows = {}
    expect(await push({ first: true })).toEqual({ settings: 'saved', trades: 'saved' })
    expect(order).toEqual(['insert user_settings', 'insert paper_accounts', 'upsert accounts'])
    order = []
    rows = { user_settings: 'v2' }
    expect(await push({ first: true, seen: {} })).toEqual({ settings: 'changed', trades: 'changed' })
    expect(order).toEqual(['insert user_settings'])
  })
})
