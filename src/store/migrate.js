// Makes saved data safe to use, and turns data saved by earlier versions into the current shape.
// Old data can turn up in localStorage on a device that hasn't been opened since, and in Supabase.

import { defaultAccounts, isDefaultAccount, makeAccount } from '../lib/trading/account'
import { newId } from '../lib/id'

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100
const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x)

/** A clean list from whatever was saved: no holes, no repeats. */
export function cleanList(list, normalize) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  return list.filter(isRecord).map(normalize).filter((item) => !seen.has(item.id) && seen.add(item.id))
}

function validDate(t) {
  if (typeof t.date === 'string' && Number.isFinite(Date.parse(t.date))) return t.date
  const seconds = Number(t.closedAt ?? t.openedAt)
  return new Date(seconds > 0 ? seconds * 1000 : Date.now()).toISOString()
}

export function normalizeTrade(t) {
  const pnl = cents(t.pnl)
  const r = t.r == null ? NaN : Number(t.r)
  const number = (n) => (n == null || !Number.isFinite(Number(n)) ? undefined : Number(n))
  // Earlier versions filed trades by type as well as by account. Dropping the type here is also what
  // tells their trades from ours if a tab still running one of them writes over our account list.
  const { accountType, ...rest } = t
  return {
    ...rest,
    ...(accountType && { oldType: accountType }),
    id: String(t.id),
    symbol: typeof t.symbol === 'string' ? t.symbol : 'ES=F',
    side: t.side === 'SHORT' ? 'SHORT' : 'LONG',
    entry: number(t.entry),
    exit: number(t.exit ?? t.closePrice),
    contracts: number(t.contracts) ?? 1,
    pnl,
    // Hand-closed losers used to be saved with a positive R.
    r: Number.isFinite(r) ? Math.sign(pnl) * Math.abs(r) : undefined,
    accountId: t.accountId ?? (accountType === 'paper' ? 'default-paper' : 'default-prop'),
    date: validDate(t),
  }
}

export function normalizeAccount(a) {
  const type = a.type === 'paper' ? 'paper' : 'prop'
  const startingBalance = Number(a.startingBalance) > 0 ? Number(a.startingBalance) : type === 'paper' ? 10000 : 50000
  const rules = Object.fromEntries(Object.entries(a.rules ?? {}).map(([k, v]) => [k, Number(v)]).filter(([, v]) => v > 0))
  return {
    ...makeAccount({ id: a.id, name: String(a.name || 'Account'), type, startingBalance, rules }),
    carry: cents(a.carry),
    peakFloor: cents(a.peakFloor),
    resetAt: a.resetAt ?? null,
    ...(a.recovered && { recovered: true }),
  }
}

/** Trades with no id of their own need the same one every time they are read, or they can't be deleted. */
function named(list) {
  const seen = new Map()
  return list.filter(isRecord).map((t) => {
    if (t.id != null) return t
    const key = ['old', t.date ?? t.closedAt, t.symbol, t.entry, t.exit ?? t.closePrice, t.pnl].join('-')
    const nth = seen.get(key) ?? 0
    seen.set(key, nth + 1)
    return { ...t, id: nth ? `${key}-${nth}` : key }
  })
}
export const cleanTrades = (list) => cleanList(Array.isArray(list) ? named(list) : [], normalizeTrade)
export const cleanAccounts = (list) => cleanList(list, normalizeAccount)
export const cleanDrawings = (list) => cleanList(list, (d) => {
  const { color, ...rest } = d // eslint-disable-line no-unused-vars
  return { symbol: 'ES=F', ...rest, id: d.id ?? newId() }
}).filter((d) => (d.type === 'hline' ? Number.isFinite(d.price) : Number.isFinite(d.p1?.time) && Number.isFinite(d.p2?.time)))

/**
 * Trades can point at an account we have no record of: earlier versions never saved the account list
 * to the cloud. Rather than lose or hide them, give each such group an account.
 */
export function adoptOrphans(accounts, trades, known = []) {
  const ids = new Set(accounts.map((a) => a.id))
  const out = [...accounts]
  for (const t of trades) {
    if (ids.has(t.accountId)) continue
    ids.add(t.accountId)
    out.push(known.find((a) => a.id === t.accountId) ?? normalizeAccount({
      id: t.accountId, name: 'Recovered account', type: (t.oldType ?? t.accountType) === 'paper' ? 'paper' : 'prop', recovered: true,
    }))
  }
  return out
}

/**
 * Accounts from the old split between `account`, `paperAccount` and `namedAccounts`. The old prop
 * and paper balances also absorbed trades made on every custom account of the same type, so those
 * are taken back out here. Trades with no type were saved by the current version, which counts each
 * on its own account only.
 */
export function ledgerFromLegacy({ account, paperAccount, namedAccounts }) {
  const trades = cleanTrades(paperAccount?.trades)
  const raw = Array.isArray(paperAccount?.trades) ? paperAccount.trades.filter(isRecord) : []
  const typeOf = new Map(raw.filter((t) => t.id != null).map((t) => [String(t.id), t.accountType]))
  const sum = (list) => list.reduce((total, t) => total + t.pnl, 0)
  const accounts = defaultAccounts()

  const settle = (index, saved, type) => {
    if (!saved) return
    const target = accounts[index]
    const startingBalance = Number(saved.startingBalance) || target.startingBalance
    const typed = trades.filter((t) => (typeOf.get(t.id) ? typeOf.get(t.id) === type : t.oldType && !typeOf.has(t.id) ? t.oldType === type : t.accountId === target.id))
    const peak = Number(saved.peakBalance)
    accounts[index] = {
      ...makeAccount({ ...target, rules: null, startingBalance }),
      carry: cents((Number(saved.balance) || startingBalance) - startingBalance - sum(typed)),
      // The old peak is only this account's own if nothing else was mixed into it.
      peakFloor: peak > startingBalance && typed.every((t) => isDefaultAccount(t.accountId)) ? cents(peak) : 0,
    }
  }
  settle(0, account, 'prop')
  settle(1, paperAccount, 'paper')

  for (const named of Array.isArray(namedAccounts) ? namedAccounts.filter(isRecord) : []) {
    const existing = accounts.find((a) => a.id === named.id)
    if (existing) {
      if (named.name) existing.name = String(named.name)
      continue
    }
    const base = normalizeAccount(named)
    const start = base.startingBalance
    accounts.push({
      ...base,
      carry: cents((Number(named.balance) || start) - start - sum(trades.filter((t) => t.accountId === named.id))),
      peakFloor: Number(named.peakBalance) > start ? cents(named.peakBalance) : 0,
    })
  }
  return { accounts: adoptOrphans(accounts, trades), trades }
}

export function migratePersisted(old, version) {
  if (version >= 1 || !old) return old
  return {
    ...ledgerFromLegacy(old),
    activeAccountId: old.activeAccountId ?? 'default-prop',
    indicators: old.indicators,
    layers: old.smcLayers,
    sessions: old.sessions,
    magnet: !!old.magnetEnabled,
    openingBox: !!old.brStrategy,
    drawings: old.drawings,
    watchlist: old.watchlist,
    // These three only ever existed on the device. They are needed once more when the cloud's copy
    // of the same old data is read.
    legacy: { namedAccounts: old.namedAccounts ?? [], activeAccountId: old.activeAccountId, watchlist: old.watchlist },
  }
}
