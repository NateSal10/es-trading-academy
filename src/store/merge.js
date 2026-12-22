// How changes made here meet what is saved in the cloud, where another tab or device may have been
// busy too. Every change is noted record by record in `pending`, so only what changed here wins:
//
//   pending = { settings: { magnet: 12 }, accounts: { id: 13 }, trades: { id: 14 }, drawings: {} }
//
// The number says which change it was, so one made while a save is in flight isn't forgotten when
// that save finishes. A pending record that is no longer in the list has been deleted.

import { adoptOrphans } from './migrate'

export const SETTINGS = ['activeAccountId', 'indicators', 'layers', 'sessions', 'magnet', 'openingBox', 'watchlist', 'rules']
export const LISTS = ['accounts', 'trades', 'drawings']

export const noPending = () => ({ settings: {}, accounts: {}, trades: {}, drawings: {} })
export const hasPending = (pending) => Object.values(pending ?? {}).some((kind) => Object.keys(kind).length > 0)

// Based on the clock so that changes made in two tabs can be put in order.
let count = 0

/** Note that these records changed: note(pending, { settings: ['magnet'], trades: [id] }). */
export function note(pending, touched) {
  const next = { ...noPending(), ...pending }
  count = Math.max(count + 1, Date.now())
  for (const [kind, ids] of Object.entries(touched)) {
    next[kind] = { ...next[kind], ...Object.fromEntries(ids.map((id) => [id, count])) }
  }
  return next
}

/** What is still pending once everything in `sent` has been saved. */
export function clearSent(pending, sent) {
  return Object.fromEntries(Object.entries(pending).map(([kind, ids]) => [
    kind, Object.fromEntries(Object.entries(ids).filter(([id, n]) => sent[kind]?.[id] !== n)),
  ]))
}

function mergeList(local, remote, pending) {
  const ours = new Map(local.filter((item) => pending[item.id]).map((item) => [item.id, item]))
  const out = []
  for (const item of remote) {
    if (!pending[item.id]) out.push(item)
    else if (ours.has(item.id)) out.push(ours.get(item.id))
    ours.delete(item.id)
  }
  return [...out, ...ours.values()]
}

/** Returns { data, pending }: the cloud's copy with our unsaved changes laid over it. */
export function mergeRemote(local, remote, pending) {
  const data = {}
  for (const key of SETTINGS) data[key] = pending.settings[key] ? local[key] : remote[key] ?? local[key]
  data.drawings = mergeList(local.drawings, remote.drawings ?? [], pending.drawings)
  const accounts = mergeList(local.accounts, remote.accounts ?? [], pending.accounts)

  // An account we reset or deleted takes the trades the cloud still has for it along.
  const resetElsewhere = new Map((remote.accounts ?? []).map((a) => [a.id, a.resetAt ?? null]))
  const cleared = new Set(Object.keys(pending.accounts).filter((id) => {
    const account = local.accounts.find((a) => a.id === id)
    return !account || (account.resetAt && resetElsewhere.get(id) !== account.resetAt)
  }))
  const theirs = (remote.trades ?? []).filter((t) => pending.trades[t.id] || !cleared.has(t.accountId))
  data.trades = mergeList(local.trades, theirs, pending.trades)

  // Another device may have deleted an account we have just traded on. The trade wins.
  data.accounts = adoptOrphans(accounts, data.trades, local.accounts)
  const adopted = data.accounts.slice(accounts.length).map((a) => a.id)
  return { data, pending: adopted.length ? note(pending, { accounts: adopted }) : pending }
}

/**
 * Take over changes another tab has made but not saved yet, so they survive that tab being closed.
 * Returns { data, pending }, or null when there is nothing newer than what we have.
 */
export function adopt(ours, ourPending, theirs, theirPending) {
  const pending = { ...ourPending }
  const data = {}
  for (const kind of LISTS) {
    const newer = Object.entries(theirPending[kind] ?? {}).filter(([id, n]) => n > (ourPending[kind][id] ?? 0))
    if (!newer.length) continue
    const ids = new Set(newer.map(([id]) => id))
    data[kind] = [...ours[kind].filter((item) => !ids.has(item.id)), ...theirs[kind].filter((item) => ids.has(item.id))]
    pending[kind] = { ...ourPending[kind], ...Object.fromEntries(newer) }
  }
  const watch = theirPending.settings?.watchlist
  if (watch > (ourPending.settings.watchlist ?? 0)) {
    data.watchlist = theirs.watchlist
    pending.settings = { ...ourPending.settings, watchlist: watch }
  }
  return Object.keys(data).length ? { data, pending } : null
}
