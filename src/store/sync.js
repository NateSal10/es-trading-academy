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
 * Returns { data, old, stale, seen } with the saved state, { data: null } for a new user, or { error }. `old`
 * is true when the rows were written by an earlier version, which kept the account list on the device;
 * pass that list in `legacy` so the two halves can be put back together. `stale` is true when only the
 * trades were, by a tab still running it. `seen` is which version of
 * each row this was, to hand to pushRemote.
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
    const version = ({ data }) => (data ? data.updated_at ?? null : undefined) // undefined: no row yet
    const seen = { user_settings: version(settings), paper_accounts: version(paper) }
    if (!settings.data && !prop.data && !paper.data) return { data: null, seen }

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
      old, seen,
      stale: !old && Array.isArray(paper.data?.trades) && paper.data.trades.some((t) => t?.accountType),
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
  return {
    paper_accounts: {
      user_id: userId, starting_balance: paper.account.startingBalance, balance: paper.balance,
      trades: s.trades, updated_at: stamp(),
    },
    accounts: {
      user_id: userId, starting_balance: prop.account.startingBalance, balance: prop.balance,
      peak_balance: prop.peak, daily_pnl: prop.daily, updated_at: stamp(),
    },
  }
}

const TAKEN = '23505' // Postgres: a row with that key is already there

/** Write a row only if it is still the one we read. Resolves to 'saved', 'changed' or 'failed'. */
async function replace(table, row, seen) {
  const rows = supabase.from(table)
  let write = rows.insert(row)
  if (seen !== undefined) {
    write = rows.update(row).eq('user_id', row.user_id)
    write = seen === null ? write.is('updated_at', null) : write.eq('updated_at', seen)
  }
  const { data, error } = await write.select('user_id').abortSignal(AbortSignal.timeout(TIMEOUT))
  if (error?.code === TAKEN) return 'changed'
  if (error) console.error('Saving failed', error)
  return error ? 'failed' : data?.length ? 'saved' : 'changed'
}

/**
 * Save the settings row, the trades, or both. Resolves to { settings, trades }, each 'saved';
 * 'changed' when another device got there first, so its work has to be read and merged before trying
 * again; or 'failed'. `first` is for rows the current version hasn't written before: the account
 * list has to land before the trades, or they would be read back as an earlier version's.
 */
export async function pushRemote(userId, state, { settings, ledger, first, seen }) {
  const attempt = async (write) => {
    try {
      return await write()
    } catch (error) {
      console.error('Saving failed', error)
      return 'failed'
    }
  }
  const rows = ledger && ledgerRows(userId, state)
  const saveSettings = () => attempt(() => (settings ? replace('user_settings', settingsRow(userId, state), seen.user_settings) : 'saved'))
  const saveTrades = () => attempt(() => (ledger ? replace('paper_accounts', rows.paper_accounts, seen.paper_accounts) : 'saved'))

  const result = {}
  if (first) {
    result.settings = await saveSettings()
    result.trades = result.settings === 'saved' ? await saveTrades() : result.settings
  } else [result.settings, result.trades] = await Promise.all([saveSettings(), saveTrades()])

  if (ledger && result.trades === 'saved') {
    // Only a copy of what the trades already say, so whoever writes last may win, and a failure can
    // wait for the next save.
    await attempt(async () => {
      const { error } = await supabase.from('accounts').upsert(rows.accounts).abortSignal(AbortSignal.timeout(TIMEOUT))
      if (error) throw error
    })
  }
  return result
}
