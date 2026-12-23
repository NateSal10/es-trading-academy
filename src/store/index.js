// Accounts, trades and chart settings. Kept in memory, saved to localStorage straight away, and
// copied to Supabase shortly after (see ./merge for how). Order handling lives in ./desk.

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { defaultAccounts, isDefaultAccount, makeAccount, propRules } from '../lib/trading/account'
import { FUTURES_SYMBOLS } from '../lib/instruments'
import { newId } from '../lib/id'
import { safeStorage } from '../lib/storage'
import { storedUser } from '../lib/supabase'
import { fetchRemote, pushRemote } from './sync'
import { adopt, clearSent, hasPending, LISTS, mergeRemote, note, noPending, SETTINGS, settle, without } from './merge'
import { cleanAccounts, cleanDrawings, cleanTrades, migratePersisted } from './migrate'

const DEFAULT_INDICATORS = { vwap: false, ema9: false, ema21: false, ema50: false, rsi: false, volume: true }
const DEFAULT_LAYERS = { fvg: false, ob: false, liq: false }
const SHADED = { asia: true, london: true, ny: true, shaded: true }
const DEFAULT_SESSIONS = { ...SHADED, asiaHL: false, londonHL: false, nyHL: false, killZones: false }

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
  rules: null, // what someone last set up on the old backtest page, carried along so it isn't lost
})

/**
 * Sessions used to start unshaded, so what is saved says "off" for people who never chose that.
 * Turn them on once. `shaded` marks settings saved since, where off means off.
 */
const withSessions = (saved) => ({ ...DEFAULT_SESSIONS, ...saved, ...(!saved?.shaded && SHADED) })

/** Fill gaps in saved data so a missing or malformed field can't break a screen. */
function complete(data) {
  const base = freshData()
  const accounts = cleanAccounts(data?.accounts)
  const next = {
    accounts: [...accounts, ...base.accounts.filter((a) => !accounts.some((b) => b.id === a.id))],
    activeAccountId: data?.activeAccountId,
    trades: cleanTrades(data?.trades),
    drawings: cleanDrawings(data?.drawings),
    indicators: { ...DEFAULT_INDICATORS, ...data?.indicators },
    layers: { ...DEFAULT_LAYERS, ...data?.layers },
    sessions: withSessions(data?.sessions),
    magnet: !!data?.magnet,
    openingBox: !!data?.openingBox,
    watchlist: Array.isArray(data?.watchlist) ? data.watchlist.filter((s) => typeof s === 'string') : base.watchlist,
    rules: data?.rules ?? null,
  }
  if (!next.accounts.some((a) => a.id === next.activeAccountId)) next.activeAccountId = 'default-prop'
  return next
}

const dataOf = (s) => Object.fromEntries(Object.keys(freshData()).map((key) => [key, s[key]]))

const tidyPending = (saved) => Object.fromEntries(Object.entries(noPending()).map(([kind, none]) => [
  kind, saved?.[kind] && typeof saved[kind] === 'object' ? saved[kind] : none,
]))

/** Everything on this device, as pending, for data the cloud has never seen. */
const everything = (data) => note(noPending(), {
  settings: SETTINGS, ...Object.fromEntries(LISTS.map((kind) => [kind, data[kind].map((item) => item.id)])),
})

/** Is there anything here the cloud doesn't have? Data from an earlier version counts until it is saved. */
const unsaved = (s) => hasPending(s.pending) || !!s.legacy

// Work that couldn't be saved before someone else signed in waits here for its owner.
const parkingSpot = (userId) => `tradeforge-unsaved-${userId}`

// Settings that say what this screen is showing. Another device changing its own shouldn't move them.
const VIEW = SETTINGS.filter((key) => key !== 'watchlist')

const STORE_KEY = 'es-academy-v2'
const RETRY = 15000
const CLASHES = 6 // times in a row another device may beat us to a save before we wait
let timer = null
let running = null // the save in progress
let again = false
let checkedAt = 0
let clashes = 0

/** Only one tab at a time may read, merge and write. */
const alone = (work) => (globalThis.navigator?.locks ? navigator.locks.request('tradeforge-save', work) : work())

const useStore = create(
  persist(
    (set, get) => {
      /**
       * Change some data and queue it to be saved. `touched` names the settings and records involved,
       * or is a function of the state that does.
       */
      const change = (touched, update) => {
        const s = get()
        const patch = typeof update === 'function' ? update(s) : update
        if (!patch) return
        const records = typeof touched === 'function' ? touched(s) : touched
        set({ ...patch, pending: note(s.pending, records) })
        schedule(records.trades || records.accounts ? 0 : 1000)
      }

      const schedule = (ms) => {
        clearTimeout(timer)
        timer = setTimeout(() => get().sync(), ms)
      }

      /** One round: read the cloud, lay our changes over it, and write back what differs. */
      const round = async () => {
        const { user } = get()
        if (!user) return
        const { data: remote, old, stale, seen, error } = await fetchRemote(user, get().legacy)
        const s = get()
        if (s.user !== user) return
        if (error) {
          console.error('Loading saved data failed', error)
          set(s.ready ? { saveState: unsaved(s) ? 'error' : s.saveState } : { loadError: true })
          schedule(RETRY)
          return
        }
        checkedAt = Date.now()

        let merged
        // What an upgrade still owes the cloud. It is worked out afresh each time until it has been
        // saved, since another device may well do the same upgrade first.
        let owed = noPending()
        const upgrading = !!remote && old && !!s.legacy
        if (!remote) {
          // New to the cloud: whatever is on this device becomes the first save.
          const data = dataOf(s)
          merged = { data, pending: everything(data) }
        } else {
          let { pending } = s
          if (s.legacy && !old) {
            // Another device upgraded first. The account list never left this one, so keep any account
            // the cloud doesn't know by name, along with its trades.
            const accounts = s.accounts.filter((a) => !remote.accounts.some((b) => b.id === a.id && (a.recovered || !b.recovered)))
            const ids = new Set(accounts.map((a) => a.id))
            const trades = s.trades.filter((t) => ids.has(t.accountId) && !remote.trades.some((r) => r.id === t.id))
            const fresh = (kind, list) => list.map((item) => item.id).filter((id) => !pending[kind][id])
            owed = note(owed, { accounts: fresh('accounts', accounts), trades: fresh('trades', trades) })
            pending = { ...pending, accounts: { ...pending.accounts, ...owed.accounts }, trades: { ...pending.trades, ...owed.trades } }
          }
          if (s.owner === user && !s.legacy) {
            // A tab still running an earlier version has saved over the account list, or over the
            // trades. It can't have known about ours, so they go back.
            if (old) pending = note(pending, { accounts: s.accounts.map((a) => a.id) })
            if (stale) {
              const lost = s.trades.filter((t) => t.savedAt && remote.accounts.some((a) => a.id === t.accountId) && !remote.trades.some((r) => r.id === t.id))
              pending = note(pending, { trades: lost.map((t) => t.id) })
            }
          }
          merged = mergeRemote(dataOf(s), remote, pending)
        }

        const next = complete(merged.data)
        set({
          ...next, ...(s.ready && Object.fromEntries(VIEW.map((key) => [key, s[key]]))),
          ...(!next.accounts.some((a) => a.id === s.activeAccountId) && { activeAccountId: next.activeAccountId }),
          owner: user, ready: true, legacy: upgrading || hasPending(owed) ? s.legacy : null, loadError: false,
          pending: clearSent(merged.pending, owed),
          saveState: upgrading || hasPending(merged.pending) ? 'saving' : 'saved',
        })
        const sent = merged.pending
        if (!upgrading && !hasPending(sent)) return

        const touched = (kind) => Object.keys(sent[kind]).length > 0
        const first = !remote || old
        const result = await pushRemote(user, next, {
          settings: first || touched('settings') || touched('accounts') || touched('drawings'),
          ledger: upgrading || touched('trades') || touched('accounts'),
          first, seen,
        })
        const after = get()
        if (after.owner !== user) return
        // Each half that landed is done with, whatever became of the other. Sending it again later
        // could undo what another device has changed in the meantime.
        const landed = noPending()
        if (result.settings === 'saved') Object.assign(landed, { settings: sent.settings, drawings: sent.drawings })
        if (result.trades === 'saved') landed.trades = sent.trades
        const both = result.settings === 'saved' && result.trades === 'saved'
        if (both) landed.accounts = sent.accounts
        const pending = clearSent(after.pending, landed)
        set({ pending, settled: settle(after.settled, clearSent(landed, owed)), ...(both && { legacy: null }) })

        const outcomes = Object.values(result)
        const outcome = ['failed', 'changed'].find((o) => outcomes.includes(o)) ?? 'saved'
        if (outcome === 'changed' && ++clashes < CLASHES) {
          // Another device saved between our reading and writing. Read again, a moment later.
          await new Promise((done) => { setTimeout(done, Math.random() * 250 * clashes) })
          again = true
          return
        }
        clashes = 0
        if (outcome !== 'saved') {
          set({ saveState: 'error' })
          schedule(RETRY)
          return
        }
        set({ saveState: hasPending(pending) ? 'saving' : 'saved' })
        // Anything that changed while we were saving still needs another go.
        if (hasPending(pending)) again = true
      }

      return {
        ...freshData(),

        // ── Saving ────────────────────────────────────────────────────────
        user: null,        // who is signed in
        owner: null,       // whose data this is; null before anyone has signed in on this device
        ready: false,      // the cloud's copy has been read, so it is safe to write
        pending: noPending(),
        settled: noPending(), // changes saved lately, for the benefit of other tabs
        legacy: null,      // leftovers from an earlier version, until they have been saved
        saveState: 'idle', // 'idle' | 'saving' | 'saved' | 'error'
        loadError: false,

        /** Someone signed in: bring their data together from this device and the cloud. */
        hydrate: (userId) => {
          const { owner, pending, legacy } = get()
          if (owner && owner !== userId) {
            const left = unsaved(get()) && JSON.stringify({ ...dataOf(get()), pending, legacy })
            // Clear up first: this device may not have room for two copies.
            set({ ...freshData(), owner: null, legacy: null, pending: noPending() })
            if (left) safeStorage.setItem(parkingSpot(owner), left)
          }
          if (owner !== userId) {
            const parked = safeStorage.getItem(parkingSpot(userId))
            if (parked) {
              safeStorage.removeItem(parkingSpot(userId))
              try {
                const { pending: waiting, legacy: old, ...data } = JSON.parse(parked)
                set({ ...complete(data), owner: userId, legacy: old ?? null, pending: tidyPending(waiting) })
              } catch { /* unreadable, so there is nothing to bring back */ }
            }
          }
          // Nobody's name was on data from an earlier version. It is this person's from here on.
          if (get().legacy) set({ owner: userId })
          set({ user: userId, ready: false, loadError: false, saveState: 'idle' })
          return get().sync()
        },

        /** Bring this device and the cloud up to date with each other. Resolves when done. */
        sync: () => {
          clearTimeout(timer)
          again = true
          running ??= (async () => {
            try {
              while (again) {
                again = false
                await alone(round)
              }
            } finally {
              running = null
            }
          })()
          return running
        },

        /** Try to save before signing out. Resolves to false if something is still unsaved. */
        finishSaving: async (ms = 4000) => {
          if (!unsaved(get())) return true
          await Promise.race([get().sync(), new Promise((done) => { setTimeout(done, ms) })])
          return !unsaved(get())
        },

        /** Signed out: forget this user, unless there is work here that hasn't been saved yet. */
        release: () => {
          clearTimeout(timer)
          if (get().owner && !unsaved(get())) set({ ...freshData(), owner: null, legacy: null })
          set({ user: null, ready: false, saveState: 'idle', loadError: false })
        },

        /** They deleted their account: leave nothing of theirs on this device, saved or not. */
        forget: () => {
          clearTimeout(timer)
          const { owner, user } = get()
          for (const id of [owner, user]) if (id) safeStorage.removeItem(parkingSpot(id))
          set({ ...freshData(), owner: null, user: null, legacy: null, ready: false, pending: noPending(), settled: noPending(), saveState: 'idle', loadError: false })
        },

        // ── Accounts ──────────────────────────────────────────────────────
        selectAccount: (id) => change({ settings: ['activeAccountId'] }, { activeAccountId: id }),
        createAccount: ({ name, type, startingBalance, rules }) => {
          const account = makeAccount({ name, type, startingBalance, rules })
          change({ settings: ['activeAccountId'], accounts: [account.id] }, (s) => ({ accounts: [...s.accounts, account], activeAccountId: account.id }))
          return account
        },
        renameAccount: (id, name) => change({ accounts: [id] }, (s) => ({
          accounts: s.accounts.map((a) => (a.id === id ? { ...a, name, recovered: undefined } : a)),
        })),
        resetAccount: (id, startingBalance) => change(
          (s) => ({ accounts: [id], trades: s.trades.filter((t) => t.accountId === id).map((t) => t.id) }),
          (s) => ({
            accounts: s.accounts.map((a) => (a.id === id ? resized(a, startingBalance, s.trades) : a)),
            trades: s.trades.filter((t) => t.accountId !== id),
          }),
        ),
        deleteAccount: (id) => {
          if (isDefaultAccount(id)) return
          change(
            (s) => ({ settings: ['activeAccountId'], accounts: [id], trades: s.trades.filter((t) => t.accountId === id).map((t) => t.id) }),
            (s) => ({
              accounts: s.accounts.filter((a) => a.id !== id),
              trades: s.trades.filter((t) => t.accountId !== id),
              activeAccountId: s.activeAccountId === id ? 'default-prop' : s.activeAccountId,
            }),
          )
        },

        // ── Trades ────────────────────────────────────────────────────────
        addTrade: (trade) => change({ trades: [trade.id] }, (s) => {
          if (s.trades.some((t) => t.id === trade.id)) return null
          // After the account's reset, even if the device that reset it has a faster clock.
          const reset = Date.parse(s.accounts.find((a) => a.id === trade.accountId)?.resetAt) || 0
          return { trades: [...s.trades, { savedAt: new Date(Math.max(Date.now(), reset + 1)).toISOString(), ...trade }] }
        }),
        updateTrade: (id, patch) => change({ trades: [id] }, (s) => ({
          trades: s.trades.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        })),
        /** Undo a deletion. Returns false if the trade's account has been reset or deleted since. */
        restoreTrade: (trade, { resetAt }) => {
          const account = get().accounts.find((a) => a.id === trade.accountId)
          if (!account || account.resetAt !== resetAt) return false
          get().addTrade({ savedAt: trade.date, ...trade }) // it is as old as it was, should a reset turn up
          return true
        },
        deleteTrade: (id) => change({ trades: [id] }, (s) => ({ trades: s.trades.filter((t) => t.id !== id) })),

        // ── Chart ─────────────────────────────────────────────────────────
        toggleIndicator: (key) => change({ settings: ['indicators'] }, (s) => ({ indicators: { ...s.indicators, [key]: !s.indicators[key] } })),
        toggleLayer: (key) => change({ settings: ['layers'] }, (s) => ({ layers: { ...s.layers, [key]: !s.layers[key] } })),
        toggleSession: (key) => change({ settings: ['sessions'] }, (s) => ({ sessions: { ...s.sessions, [key]: !s.sessions[key] } })),
        toggleMagnet: () => change({ settings: ['magnet'] }, (s) => ({ magnet: !s.magnet })),
        toggleOpeningBox: () => change({ settings: ['openingBox'] }, (s) => ({ openingBox: !s.openingBox })),
        addDrawing: (drawing) => {
          const id = drawing.id ?? newId()
          change({ drawings: [id] }, (s) => ({ drawings: [...s.drawings, { ...drawing, id }] }))
        },
        updateDrawing: (id, patch) => change({ drawings: [id] }, (s) => ({
          drawings: s.drawings.map((d) => (d.id === id ? { ...d, ...patch } : d)),
        })),
        removeDrawings: (ids) => change({ drawings: ids }, (s) => ({ drawings: s.drawings.filter((d) => !ids.includes(d.id)) })),
        restoreDrawings: (drawings) => change({ drawings: drawings.map((d) => d.id) }, (s) => ({ drawings: [...s.drawings, ...drawings] })),

        addToWatchlist: (symbol) => change({ settings: ['watchlist'] }, (s) => (
          s.watchlist.includes(symbol) ? null : { watchlist: [...s.watchlist, symbol] }
        )),
        removeFromWatchlist: (symbol) => change({ settings: ['watchlist'] }, (s) => ({ watchlist: s.watchlist.filter((w) => w !== symbol) })),

      }
    },
    {
      name: STORE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      migrate: migratePersisted,
      merge: (saved, current) => ({
        ...current, ...complete(saved),
        owner: saved?.owner ?? (saved?.legacy && storedUser()?.id) ?? null, legacy: saved?.legacy ?? null, pending: tidyPending(saved?.pending), settled: tidyPending(saved?.settled),
      }),
      partialize: (s) => ({ ...dataOf(s), owner: s.owner, legacy: s.legacy, pending: s.pending, settled: s.settled }),
    },
  ),
)

/** Start an account over. Limits that follow the standard rules are scaled to the new size. */
function resized(account, startingBalance = account.startingBalance, trades = []) {
  const standard = account.rules && Object.entries(propRules(account.startingBalance)).every(([k, v]) => account.rules[k] === v)
  // Everything traded so far goes, including anything saved by a device with a faster clock.
  const saved = trades.filter((t) => t.accountId === account.id).map((t) => Date.parse(t.savedAt) || 0)
  const resetAt = new Date(saved.reduce((a, b) => Math.max(a, b), Date.now())).toISOString()
  return {
    ...account, startingBalance, carry: 0, peakFloor: 0, resetAt, recovered: undefined,
    rules: standard ? propRules(startingBalance) : account.rules,
  }
}

if (typeof window !== 'undefined') {
  const catchUp = () => { if (useStore.getState().user) useStore.getState().sync() }
  window.addEventListener('online', catchUp)
  document.addEventListener('visibilitychange', () => {
    // Coming back to the tab: pick up what other devices did. Leaving it: save now, not in a second.
    if (document.hidden ? hasPending(useStore.getState().pending) : Date.now() - checkedAt > 30000) catchUp()
  })
  // Another tab changed something. Its unsaved work is taken over here in case it gets closed, and
  // anything it has already saved is read back from the cloud.
  const shared = (d) => JSON.stringify([d.accounts, d.trades, d.drawings, d.watchlist])
  let soon = null
  window.addEventListener('storage', (e) => {
    const s = useStore.getState()
    if (e.key !== STORE_KEY || !e.newValue || !s.user) return
    let theirs
    try { theirs = JSON.parse(e.newValue).state } catch { return }
    if (!theirs || ![s.owner, s.user].includes(theirs.owner ?? null)) return // someone else's
    const data = complete(theirs)
    const settled = settle(s.settled, tidyPending(theirs.settled))
    const pending = without(s.pending, settled) // what that tab has saved for us needn't be saved again
    const taken = adopt(s, pending, data, tidyPending(theirs.pending), settled)
    if (taken) useStore.setState({ ...complete({ ...dataOf(s), ...taken.data }), pending: taken.pending, settled })
    else if (JSON.stringify([pending, settled]) !== JSON.stringify([s.pending, s.settled])) useStore.setState({ pending, settled })
    if (!taken && shared(data) === shared(s)) return
    clearTimeout(soon)
    soon = setTimeout(catchUp, 1500)
  })
}

export const useActiveAccount = () => useStore((s) => s.accounts.find((a) => a.id === s.activeAccountId) ?? s.accounts[0])

export default useStore
