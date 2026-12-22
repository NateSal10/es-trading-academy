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
import { ledgerFromLegacy, normalizeAccount, normalizeDrawings, normalizeTrade } from './migrate'

const WORKSPACE = '__workspace'

const defined = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v != null))

/** Returns { data } with the saved state, { data: null } for a new user, or { error }. */
export async function fetchRemote(userId) {
  try {
    const read = (table) => supabase.from(table).select('*').eq('user_id', userId).maybeSingle()
    const [settings, prop, paper] = await Promise.all([read('user_settings'), read('accounts'), read('paper_accounts')])
    const error = settings.error || prop.error || paper.error
    if (error) return { error }
    if (!settings.data && !prop.data && !paper.data) return { data: null }

    const s = settings.data ?? {}
    const { [WORKSPACE]: workspace, ...indicators } = s.indicators ?? {}
    const ledger = workspace?.accounts
      ? { accounts: workspace.accounts.map(normalizeAccount), trades: (paper.data?.trades ?? []).map(normalizeTrade) }
      : ledgerFromLegacy({
          account: prop.data && {
            startingBalance: prop.data.starting_balance, balance: prop.data.balance, peakBalance: prop.data.peak_balance,
          },
          paperAccount: paper.data && {
            startingBalance: paper.data.starting_balance, balance: paper.data.balance, trades: paper.data.trades ?? [],
          },
        })

    return {
      data: defined({
        ...ledger,
        activeAccountId: workspace?.activeAccountId,
        watchlist: workspace?.watchlist,
        rules: workspace?.rules,
        indicators,
        layers: s.smc_layers,
        sessions: s.sessions,
        magnet: s.magnet_enabled,
        openingBox: s.br_strategy,
        drawings: s.drawings && normalizeDrawings(s.drawings),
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

/** Save the parts named in `kinds`. Resolves to true only if every write landed. */
export async function pushRemote(userId, state, kinds) {
  const writes = []
  if (kinds.includes('settings')) writes.push(['user_settings', settingsRow(userId, state)])
  if (kinds.includes('ledger')) writes.push(...ledgerRows(userId, state))
  try {
    const results = await Promise.all(writes.map(([table, row]) => supabase.from(table).upsert(row)))
    const failed = results.find((r) => r.error)
    if (failed) console.error('Saving failed', failed.error)
    return !failed
  } catch (error) {
    console.error('Saving failed', error)
    return false
  }
}
