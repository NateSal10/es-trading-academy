// Reads and writes the Supabase rows. Only this file knows about table and column names.
//
//   user_settings   chart settings and drawings, plus the account list and watchlist, which live
//                   under a reserved key in the `indicators` JSON so no schema change is needed
//   paper_accounts  every trade, and the default paper account's balance
//   accounts        the default prop account's balance
//
// The last two keep their balances filled in for anything else that reads the tables, but the app
// itself always works balances out from trades.

import { supabase } from '../lib/supabase'
import { summarize } from '../lib/trading/account'
import { cleanAccounts, cleanDrawings, cleanTrades, ledgerFromLegacy } from './migrate'

const WORKSPACE = '__workspace'
const TIMEOUT = 15000

const defined = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v != null))

/**
 * Returns { data, old } with the saved state, { data: null } for a new user, or { error }. `old` is
 * true when the rows were written by an earlier version, which kept the account list on the device;
 * pass that list in `legacy` so the two halves can be put back together.
 */
export async function fetchRemote(userId, legacy) {
  try {
    // Without a working sign-in the tables look empty rather than refusing, and empty means "new user".
    const { data: auth } = await supabase.auth.getSession()
    if (auth?.session?.user?.id !== userId) return { error: new Error('Not signed in') }
    const read = (table) => supabase.from(table).select('*').eq('user_id', userId).abortSignal(AbortSignal.timeout(TIMEOUT)).maybeSingle()
    const [settings, prop, paper] = await Promise.all([read('user_settings'), read('accounts'), read('paper_accounts')])
    const error = settings.error || prop.error || paper.error
    if (error) return { error }
    if (!settings.data && !prop.data && !paper.data) return { data: null }

    const s = settings.data ?? {}
    const { [WORKSPACE]: workspace, ...indicators } = s.indicators ?? {}
    const old = !Array.isArray(workspace?.accounts)
    const ledger = old
      ? ledgerFromLegacy({
          account: prop.data && {
            startingBalance: prop.data.starting_balance, balance: prop.data.balance, peakBalance: prop.data.peak_balance,
          },
          paperAccount: paper.data && {
            startingBalance: paper.data.starting_balance, balance: paper.data.balance, trades: paper.data.trades,
          },
          namedAccounts: legacy?.namedAccounts,
        })
      : { accounts: cleanAccounts(workspace.accounts), trades: cleanTrades(paper.data?.trades) }

    return {
      old,
      data: defined({
        ...ledger,
        activeAccountId: workspace?.activeAccountId ?? (old ? legacy?.activeAccountId : null),
        watchlist: workspace?.watchlist ?? (old ? legacy?.watchlist : null),
        rules: workspace?.rules,
        indicators,
        layers: s.smc_layers,
        sessions: s.sessions,
        magnet: s.magnet_enabled,
        openingBox: s.br_strategy,
        drawings: cleanDrawings(s.drawings),
      }),
    }
  } catch (error) {
    return { error }
  }
}

const stamp = () => new Date().toISOString()

function settingsRow(userId, s) {
  return {
    user_id: userId,
    indicators: {
      ...s.indicators,
      [WORKSPACE]: { accounts: s.accounts, activeAccountId: s.activeAccountId, watchlist: s.watchlist, rules: s.rules },
    },
    smc_layers: s.layers,
    sessions: s.sessions,
    magnet_enabled: s.magnet,
    br_strategy: s.openingBox,
    drawings: s.drawings,
    updated_at: stamp(),
  }
}

function ledgerRows(userId, s) {
  const prop = summarize(s.accounts.find((a) => a.id === 'default-prop'), s.trades)
  const paper = summarize(s.accounts.find((a) => a.id === 'default-paper'), s.trades)
  return [
    ['paper_accounts', {
      user_id: userId, starting_balance: paper.account.startingBalance, balance: paper.balance,
      trades: s.trades, updated_at: stamp(),
    }],
    ['accounts', {
      user_id: userId, starting_balance: prop.account.startingBalance, balance: prop.balance,
      peak_balance: prop.peak, daily_pnl: prop.daily, updated_at: stamp(),
    }],
  ]
}

/** Save the settings row, the trades, or both. Resolves to true only if every write landed. */
export async function pushRemote(userId, state, { settings, ledger }) {
  const writes = []
  if (settings) writes.push(['user_settings', settingsRow(userId, state)])
  if (ledger) writes.push(...ledgerRows(userId, state))
  try {
    const results = await Promise.all(writes.map(([table, row]) => supabase.from(table).upsert(row).abortSignal(AbortSignal.timeout(TIMEOUT))))
    const failed = results.find((r) => r.error)
    if (failed) console.error('Saving failed', failed.error)
    return !failed
  } catch (error) {
    console.error('Saving failed', error)
    return false
  }
}
