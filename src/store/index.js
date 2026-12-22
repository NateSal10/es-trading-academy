// Accounts, trades and chart settings. Kept in memory, saved to localStorage straight away, and
// copied to Supabase shortly after. Order handling lives in ./desk.

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { defaultAccounts, isDefaultAccount, makeAccount } from '../lib/trading/account'
import { FUTURES_SYMBOLS } from '../lib/instruments'
import { newId } from '../lib/id'
import { fetchRemote, pushRemote } from './sync'
import { migratePersisted } from './migrate'

const DEFAULT_INDICATORS = { vwap: true, ema9: false, ema21: true, ema50: false, rsi: false, volume: true }
const DEFAULT_LAYERS = { fvg: false, ob: false, liq: false }
const DEFAULT_SESSIONS = { asia: false, london: false, ny: false, asiaHL: false, londonHL: false, nyHL: false, killZones: false }

const freshData = () => ({
  accounts: defaultAccounts(),
  activeAccountId: 'default-prop',
  trades: [],
  drawings: [],
  indicators: DEFAULT_INDICATORS,
  layers: DEFAULT_LAYERS,
  sessions: DEFAULT_SESSIONS,
  magnet: false,
  openingBox: false,
  watchlist: FUTURES_SYMBOLS,
  rules: null, // the backtest page's current rule set
})

/** Fill gaps in saved data so a missing or malformed field can't break a screen. */
function complete(data) {
  const base = freshData()
  const next = { ...base, ...data }
  next.accounts = Array.isArray(data?.accounts) && data.accounts.length ? data.accounts : base.accounts
  for (const fallback of base.accounts) {
    if (!next.accounts.some((a) => a.id === fallback.id)) next.accounts = [...next.accounts, fallback]
  }
  next.trades = Array.isArray(data?.trades) ? data.trades : []
  next.drawings = Array.isArray(data?.drawings) ? data.drawings : []
  next.watchlist = Array.isArray(data?.watchlist) ? data.watchlist : base.watchlist
  next.indicators = { ...DEFAULT_INDICATORS, ...data?.indicators }
  next.layers = { ...DEFAULT_LAYERS, ...data?.layers }
  next.sessions = { ...DEFAULT_SESSIONS, ...data?.sessions }
  if (!next.accounts.some((a) => a.id === next.activeAccountId)) next.activeAccountId = 'default-prop'
  return next
}

const dataOf = (s) => Object.fromEntries(Object.keys(freshData()).map((key) => [key, s[key]]))

/** Unsaved local changes meet newer remote data: keep ours, and add trades made elsewhere. */
export function mergeUnsaved(local, remote, dirty) {
  const base = dirty.settings ? { ...remote, ...local } : { ...local, ...remote }
  if (!dirty.ledger) return { ...base, trades: remote.trades ?? [] }
  const ours = new Set(local.trades.map((t) => t.id))
  const accounts = new Map(base.accounts.map((a) => [a.id, a]))
  const elsewhere = (remote.trades ?? []).filter((t) => {
    const account = accounts.get(t.accountId)
    return !ours.has(t.id) && account && !(account.resetAt && t.date <= account.resetAt)
  })
  return { ...base, trades: [...elsewhere, ...local.trades] }
}

let timer = null
let running = false
let hydration = 0

const useStore = create(
  persist(
    (set, get) => {
      /** Change some data and queue it to be saved. */
      const change = (kinds, update) => {
        set((s) => {
          const patch = typeof update === 'function' ? update(s) : update
          if (!patch) return s
          const dirty = { ...s.dirty }
          for (const kind of kinds) dirty[kind] = (dirty[kind] || 0) + 1
          return { ...patch, dirty }
        })
        schedule(kinds.includes('ledger') ? 0 : 1000)
      }

      const schedule = (ms) => {
        clearTimeout(timer)
        timer = setTimeout(() => get().flush(), ms)
      }

      return {
        ...freshData(),

        // ── Saving ────────────────────────────────────────────────────────
        owner: null,       // whose data this is
        ready: false,      // remote data has been read, so it is safe to write
        dirty: {},         // counts of changes not yet saved, by kind
        saveState: 'idle', // 'idle' | 'saving' | 'saved' | 'error'
        loadError: false,

        hydrate: async (userId) => {
          const run = ++hydration
          const known = get().owner === userId
          if (get().owner && !known) set({ ...freshData(), dirty: {} })
          set({ ready: false, loadError: false })

          const { data, error } = await fetchRemote(userId)
          if (run !== hydration) return
          if (error) {
            console.error('Loading saved data failed', error)
            set({ loadError: true })
            return
          }
          const s = get()
          const unsaved = known && (s.dirty.settings || s.dirty.ledger)
          let next
          let dirty = {}
          if (data && unsaved) {
            next = mergeUnsaved(dataOf(s), data, s.dirty)
            dirty = s.dirty
          } else if (data) {
            next = data
          } else {
            // New to the server: whatever is on this device becomes the first save.
            next = dataOf(s)
            dirty = { settings: 1, ledger: 1 }
          }
          set({ ...complete(next), owner: userId, ready: true, dirty, saveState: dirty.settings || dirty.ledger ? 'idle' : 'saved' })
          get().flush()
        },

        flush: async () => {
          clearTimeout(timer)
          const { owner, ready, dirty } = get()
          const kinds = Object.keys(dirty).filter((k) => dirty[k])
          if (!ready || !owner || !kinds.length || running) return
          running = true
          set({ saveState: 'saving' })
          const ok = await pushRemote(owner, get(), kinds)
          running = false
          if (get().owner !== owner) return
          if (!ok) {
            set({ saveState: 'error' })
            schedule(15000)
            return
          }
          set((s) => {
            // Anything that changed while we were saving still needs another go.
            const left = Object.fromEntries(Object.entries(s.dirty).filter(([k, n]) => n !== dirty[k]))
            return { dirty: left, saveState: Object.keys(left).length ? 'saving' : 'saved' }
          })
          if (Object.keys(get().dirty).length) schedule(0)
        },

        /** Signed out: forget this user, unless there is work here that hasn't been saved yet. */
        release: () => {
          clearTimeout(timer)
          hydration++
          const { dirty, owner } = get()
          if (owner && (dirty.settings || dirty.ledger)) set({ ready: false, saveState: 'idle' })
          else set({ ...freshData(), owner: null, ready: false, dirty: {}, saveState: 'idle', loadError: false })
        },

        // ── Accounts ──────────────────────────────────────────────────────
        selectAccount: (id) => change(['settings'], { activeAccountId: id }),
        createAccount: ({ name, type, startingBalance, rules }) => {
          const account = makeAccount({ name, type, startingBalance, rules })
          change(['settings'], (s) => ({ accounts: [...s.accounts, account], activeAccountId: account.id }))
          return account
        },
        renameAccount: (id, name) => change(['settings'], (s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, name } : a)),
        })),
        resetAccount: (id, startingBalance) => change(['settings', 'ledger'], (s) => ({
          accounts: s.accounts.map((a) => (a.id === id
            ? { ...a, startingBalance: startingBalance ?? a.startingBalance, carry: 0, peakFloor: 0, resetAt: new Date().toISOString() }
            : a)),
          trades: s.trades.filter((t) => t.accountId !== id),
        })),
        deleteAccount: (id) => {
          if (isDefaultAccount(id)) return
          change(['settings', 'ledger'], (s) => ({
            accounts: s.accounts.filter((a) => a.id !== id),
            trades: s.trades.filter((t) => t.accountId !== id),
            activeAccountId: s.activeAccountId === id ? 'default-prop' : s.activeAccountId,
          }))
        },

        // ── Trades ────────────────────────────────────────────────────────
        addTrade: (trade) => change(['ledger'], (s) => (
          s.trades.some((t) => t.id === trade.id) ? null : { trades: [...s.trades, { ...trade, id: trade.id ?? newId() }] }
        )),
        updateTrade: (id, patch) => change(['ledger'], (s) => ({
          trades: s.trades.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        })),
        deleteTrade: (id) => change(['ledger'], (s) => ({ trades: s.trades.filter((t) => t.id !== id) })),

        // ── Chart ─────────────────────────────────────────────────────────
        toggleIndicator: (key) => change(['settings'], (s) => ({ indicators: { ...s.indicators, [key]: !s.indicators[key] } })),
        toggleLayer: (key) => change(['settings'], (s) => ({ layers: { ...s.layers, [key]: !s.layers[key] } })),
        toggleSession: (key) => change(['settings'], (s) => ({ sessions: { ...s.sessions, [key]: !s.sessions[key] } })),
        toggleMagnet: () => change(['settings'], (s) => ({ magnet: !s.magnet })),
        toggleOpeningBox: () => change(['settings'], (s) => ({ openingBox: !s.openingBox })),
        addDrawing: (drawing) => change(['settings'], (s) => ({ drawings: [...s.drawings, { id: newId(), ...drawing }] })),
        updateDrawing: (id, patch) => change(['settings'], (s) => ({
          drawings: s.drawings.map((d) => (d.id === id ? { ...d, ...patch } : d)),
        })),
        removeDrawing: (id) => change(['settings'], (s) => ({ drawings: s.drawings.filter((d) => d.id !== id) })),
        setDrawings: (drawings) => change(['settings'], { drawings }),

        addToWatchlist: (symbol) => change(['settings'], (s) => (
          s.watchlist.includes(symbol) ? null : { watchlist: [...s.watchlist, symbol] }
        )),
        removeFromWatchlist: (symbol) => change(['settings'], (s) => ({ watchlist: s.watchlist.filter((w) => w !== symbol) })),

        setRules: (rules) => change(['settings'], { rules }),
      }
    },
    {
      name: 'es-academy-v2',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      migrate: migratePersisted,
      merge: (saved, current) => ({ ...current, ...complete(saved), owner: saved?.owner ?? null, dirty: saved?.dirty ?? {} }),
      partialize: (s) => ({ ...dataOf(s), owner: s.owner, dirty: s.dirty }),
    },
  ),
)

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => useStore.getState().flush())
}

export const useActiveAccount = () => useStore((s) => s.accounts.find((a) => a.id === s.activeAccountId) ?? s.accounts[0])

export default useStore
