// Turns data saved by earlier versions into the current shape. Two places can still hold it:
// localStorage on a device that hasn't been opened since, and the Supabase rows.

import { defaultAccounts, isDefaultAccount, makeAccount } from '../lib/trading/account'
import { newId } from '../lib/id'

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100

export function normalizeTrade(t) {
  const pnl = cents(t.pnl)
  const r = Number(t.r)
  return {
    ...t,
    id: t.id ?? newId(),
    symbol: t.symbol ?? 'ES=F',
    exit: t.exit ?? t.closePrice,
    contracts: t.contracts ?? 1,
    pnl,
    // Hand-closed losers used to be saved with a positive R.
    r: Number.isFinite(r) ? Math.sign(pnl) * Math.abs(r) : undefined,
    accountId: t.accountId ?? (t.accountType === 'paper' ? 'default-paper' : 'default-prop'),
    date: t.date ?? new Date().toISOString(),
  }
}

export function normalizeAccount(a) {
  const base = makeAccount(a)
  return { ...base, carry: cents(a.carry), peakFloor: cents(a.peakFloor), resetAt: a.resetAt ?? null }
}

/**
 * Accounts from the old split between `account`, `paperAccount` and `namedAccounts`. The old prop
 * and paper balances also absorbed trades made on every custom account of the same type, so those
 * are taken back out here.
 */
export function ledgerFromLegacy({ account, paperAccount, namedAccounts }) {
  const raw = paperAccount?.trades ?? []
  const trades = raw.map(normalizeTrade)
  const sum = (list) => list.reduce((total, t) => total + cents(t.pnl), 0)
  const accounts = defaultAccounts()

  const settle = (target, saved, type) => {
    if (!saved) return
    const startingBalance = Number(saved.startingBalance) || target.startingBalance
    Object.assign(target, makeAccount({ ...target, startingBalance }))
    const typed = raw.filter((t) => (t.accountType ?? 'prop') === type)
    target.carry = cents((Number(saved.balance) || startingBalance) - startingBalance - sum(typed))
    if (Number(saved.peakBalance) > startingBalance && !typed.some((t) => t.accountId && !isDefaultAccount(t.accountId))) {
      target.peakFloor = cents(saved.peakBalance)
    }
  }
  settle(accounts[0], account, 'prop')
  settle(accounts[1], paperAccount, 'paper')

  for (const named of namedAccounts ?? []) {
    if (isDefaultAccount(named.id)) {
      accounts.find((a) => a.id === named.id).name = named.name
      continue
    }
    const startingBalance = Number(named.startingBalance) || 50000
    accounts.push(normalizeAccount({
      ...named, startingBalance,
      carry: (Number(named.balance) || startingBalance) - startingBalance - sum(trades.filter((t) => t.accountId === named.id)),
    }))
  }

  // Trades whose account was deleted used to linger unseen. Nothing can show them, so let them go.
  const known = new Set(accounts.map((a) => a.id))
  return { accounts, trades: trades.filter((t) => known.has(t.accountId)) }
}

export const normalizeDrawings = (drawings) =>
  (drawings ?? [])
    .filter((d) => d && (d.type === 'hline' ? Number.isFinite(d.price) : d.p1?.time && d.p2?.time))
    .map(({ color, ...d }) => ({ symbol: 'ES=F', ...d })) // eslint-disable-line no-unused-vars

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
    drawings: normalizeDrawings(old.drawings),
    watchlist: old.watchlist,
  }
}
