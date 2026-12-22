// The trading desk: what the chart is showing, the order ticket, the one order you can have on, and
// replay. A live order is saved on this device, so closing the tab doesn't lose it; when you come
// back it is checked against everything that traded in the meantime.

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  advanceAll, barsSince, closeTrade, cursorAt, expectedFill, fillIfBetter, moveOrder, placeOrder, validateExits, validateOrder,
} from '../lib/trading/engine'
import { maxSize, summarize } from '../lib/trading/account'
import { TIMEFRAMES } from '../lib/feed/candles'
import { pinContract, unpinContract } from '../lib/feed/feed'
import { defaultStop, isFuture, roundToTick, shortSymbol, tickSize, unitName } from '../lib/instruments'
import { price as show, signedMoney } from '../lib/format'
import { safeStorage } from '../lib/storage'
import useStore from './index'
import { toast } from './toast'

const dir = (side) => (side === 'LONG' ? 1 : -1)

const freshTicket = (symbol, price, contracts = 1) => {
  const stop = defaultStop(symbol, price)
  return {
    side: null, type: 'market', contracts,
    entry: null, trigger: null,
    stop, target: +(stop * 2).toFixed(2),
    trailOn: false, trail: +(stop / 2).toFixed(2),
  }
}

/** Starting prices for a pending order: a little away from the market, on the side the type needs. */
function startingPrices(ticket, symbol, last) {
  if (last == null || !ticket.side || ticket.type === 'market') return { entry: null, trigger: null }
  const away = defaultStop(symbol, last) / 4
  const sign = ticket.type === 'limit' ? -1 : 1
  const level = roundToTick(last + away * sign * dir(ticket.side), symbol)
  return { entry: level, trigger: ticket.type === 'stop_limit' ? level : null }
}

/**
 * The order the ticket currently describes, priced against `last`. Stops and targets on the ticket are
 * distances, measured from where the order should fill.
 */
export function draftOrder(ticket, symbol, last) {
  if (!ticket.side) return null
  if (ticket.type === 'market' ? last == null : ticket.entry == null) return null
  const d = dir(ticket.side)
  const order = {
    symbol, side: ticket.side, type: ticket.type, contracts: ticket.contracts,
    entry: ticket.type === 'market' ? last : roundToTick(ticket.entry, symbol),
    trigger: ticket.type === 'stop_limit' ? roundToTick(ticket.trigger, symbol) : null,
    trail: ticket.trailOn ? ticket.trail : null,
  }
  const fill = expectedFill(order, last)
  // Rounded to a tick but never to nothing, so a typed 0.13 is still a real stop.
  const reach = (points) => (points > 0 ? Math.max(tickSize(symbol), roundToTick(points, symbol)) : NaN)
  return { ...order, sl: roundToTick(fill - reach(ticket.stop) * d, symbol), tp: roundToTick(fill + reach(ticket.target) * d, symbol) }
}

const describe = (order) => `${order.side === 'LONG' ? 'Bought' : 'Sold'} ${order.contracts} ${shortSymbol(order.symbol)} at ${show(order.entry)}`

export const REASONS = {
  target: 'Target hit',
  stop: 'Stopped out',
  trail: 'Trailing stop hit',
  manual: 'Closed by hand',
}

/** Whether these are the prices an order was opened on: the same source, and the same contract month. */
export const samePrices = (order, { source, contract }) =>
  order.mode !== 'live' || ((order.source ?? null) === (source ?? null) && (order.contract ?? null) === (contract ?? null))

/**
 * Candles that can't change any more, which is all a replay may show. Yahoo runs about ten minutes
 * behind, so the newest one counts as still forming unless it was fetched well after it should have
 * ended. What matters is when it was fetched, not what time it is now.
 */
const finished = ({ candles, updatedAt }, seconds) => {
  const last = candles.at(-1)
  return last && last.time + seconds > updatedAt / 1000 - 1800 ? candles.slice(0, -1) : candles
}

/** Why an order is too big for its account at the price it should fill at, or null. */
function tooBig(order, last) {
  const { accounts, trades } = useStore.getState()
  const account = accounts.find((a) => a.id === order.accountId)
  if (!account) return null
  const futures = isFuture(order.symbol)
  const limit = maxSize(account, summarize(account, trades).balance, futures, expectedFill(order, last))
  return order.contracts > limit ? `This account can hold ${limit} ${unitName(order.symbol, limit)} at most${futures ? '' : ' at that price'}.` : null
}

const NOTHING = { order: null, cursor: null, changedAt: 0 }

const initial = () => ({
  symbol: 'ES=F',
  timeframe: '5m',
  ticket: freshTicket('ES=F', null),
  order: null,
  cursor: null,
  changedAt: 0,   // when the live order last changed, so open tabs can tell whose copy is newer
  parked: NOTHING, // the live order as other tabs have it, while this one is in a replay
  result: null,   // the trade that just finished, until dismissed
  replay: null,   // { candles, seconds, index, playing, speed, waiting, clock }
  drawTool: null, // 'hline' | 'line' | 'box'
})

const DESK_KEY = 'tradeforge-desk'
const REPLAY_KEY = 'tradeforge-replay'

/** The live order to save: this tab's own, or while it is in a replay, what it knows of the others'. */
const liveOrder = (s) => (s.replay ? s.parked : { order: s.order, cursor: s.order ? s.cursor : null, changedAt: s.changedAt })

/** A replay belongs to its tab. Reloading picks it up again at the same moment. */
function reopenReplay(saved) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(REPLAY_KEY))
    if (!kept || kept.userId !== saved?.userId) return null
    const { symbol, timeframe, order, ...replay } = kept
    return {
      symbol, timeframe, order, ticket: freshTicket(symbol, null), parked: { order: saved.order, cursor: saved.cursor, changedAt: saved.changedAt ?? 0 },
      replay: { ...replay, candles: [], index: 0, playing: false, waiting: true },
    }
  } catch { return null }
}

const useDesk = create(
  persist(
    (set, get) => {
      const finish = (trade) => {
        useStore.getState().addTrade(get().order?.source === 'sim' ? { ...trade, simulated: true } : trade)
        set((s) => ({
          order: null, cursor: null, result: trade,
          replay: s.replay && { ...s.replay, playing: false },
        }))
        toast(`${REASONS[trade.reason]}: ${signedMoney(trade.pnl)}`, { fill: true, tone: trade.pnl > 0 ? 'up' : trade.pnl < 0 ? 'down' : 'info' })
      }

      const settle = (before, { order, trade }, patch = {}) => {
        if (trade) {
          if (before.status === 'working') toast('Your order filled.', { fill: true })
          finish(trade)
          set((s) => ({ ...patch, cursor: null, replay: patch.replay ?? s.replay }))
          return
        }
        if (before.status === 'working' && order.status === 'open') toast(`${describe(order)}.`, { fill: true, tone: order.side === 'LONG' ? 'up' : 'down' })
        set({ ...patch, order })
      }

      return {
        ...initial(),
        userId: null,
        /** Orders are saved per device. If someone else signs in, they start with a clean desk. */
        claim: (userId) => {
          const { userId: previous } = get()
          if (previous && previous !== userId) set({ ...initial(), acknowledged: {}, changedAt: Date.now() })
          set({ userId })
        },

        // Accounts whose loss limit was reached and that you chose to keep trading, by trading day.
        acknowledged: {},
        acknowledge: (accountId, day) => set((s) => ({ acknowledged: { ...s.acknowledged, [accountId]: day } })),

        // ── Chart ─────────────────────────────────────────────────────────
        setSymbol: (symbol) => {
          const { symbol: current, order, replay, ticket } = get()
          if (symbol === current) return true
          if (replay && order) {
            toast('Finish or cancel your replay trade before changing symbol.', { tone: 'warn' })
            return false
          }
          set({
            symbol, drawTool: null, result: null,
            ticket: { ...freshTicket(symbol, null, ticket.contracts) },
            replay: replay && { ...replay, playing: false, waiting: true, clock: get().replayClock() },
          })
          return true
        },
        setTimeframe: (timeframe) => {
          const { timeframe: current, order, replay } = get()
          if (timeframe === current) return
          if (replay && order) {
            toast('Finish or cancel your replay trade before changing timeframe.', { tone: 'warn' })
            return
          }
          set({
            timeframe, drawTool: null,
            replay: replay && { ...replay, playing: false, waiting: true, clock: get().replayClock() },
          })
        },
        setDrawTool: (tool) => set((s) => ({ drawTool: s.drawTool === tool ? null : tool })),

        // ── Ticket ────────────────────────────────────────────────────────
        setSide: (side, last) => set((s) => {
          if (s.ticket.side === side) return {}
          const ticket = { ...s.ticket, side }
          // The first price for a stock decides its stop distance.
          if (!isFuture(s.symbol) && last != null && !s.ticket.side) Object.assign(ticket, (({ stop, target, trail }) => ({ stop, target, trail }))(freshTicket(s.symbol, last)))
          return { ticket: { ...ticket, ...startingPrices(ticket, s.symbol, last) }, result: null, drawTool: null }
        }),
        setType: (type, last) => set((s) => {
          const ticket = { ...s.ticket, type }
          return { ticket: { ...ticket, ...startingPrices(ticket, s.symbol, last) } }
        }),
        setTicket: (patch) => set((s) => ({ ticket: { ...s.ticket, ...patch } })),
        /** The market moved to different prices altogether, so levels picked against the old ones mean nothing. */
        repriceTicket: (last) => set((s) => (s.ticket.side ? { ticket: { ...s.ticket, ...startingPrices(s.ticket, s.symbol, last) } } : {})),
        clearTicket: () => set((s) => ({ ticket: { ...s.ticket, side: null, entry: null, trigger: null } })),

        /** Move one of the draft's lines, from a chart drag or click. */
        moveDraft: (line, price, last) => {
          const { ticket, symbol } = get()
          const draft = draftOrder(ticket, symbol, last)
          if (!draft) return
          const p = roundToTick(price, symbol)
          const d = dir(ticket.side)
          const tick = tickSize(symbol)
          const fill = expectedFill(draft, last)
          if (line === 'entry' && ticket.type !== 'market') get().setTicket({ entry: p })
          if (line === 'trigger') get().setTicket({ trigger: p })
          if (line === 'sl') get().setTicket({ stop: Math.max(tick, +((fill - p) * d).toFixed(2)) })
          if (line === 'tp') get().setTicket({ target: Math.max(tick, +((p - fill) * d).toFixed(2)) })
        },

        // `quote` is what the trader is looking at: { bar, last, source, contract, blocked }, where
        // `blocked` says why live prices can't be traded on just now.

        /** Send the ticket. Returns an error message, or null once the order is in. */
        submit: (quote) => {
          const { bar, last, source = null, contract = null, blocked } = quote
          const { ticket, symbol, order, replay } = get()
          if (order) return 'You already have an order on.'
          if (blocked) return blocked
          if (replay && replay.index >= replay.candles.length) return 'Replay has reached the end of its prices. Go back to trade.'
          const accountId = useStore.getState().activeAccountId
          const draft = draftOrder(ticket, symbol, last)
          if (!draft) return 'Choose buy or sell first.'
          const problem = validateOrder(draft, last) ?? tooBig({ ...draft, accountId }, last)
          if (problem) return problem
          if (!replay && contract) pinContract(symbol, contract)
          const placed = placeOrder({
            ...draft, accountId, mode: replay ? 'replay' : 'live', source, contract,
          }, last, bar.time)
          set((s) => ({
            order: placed, cursor: cursorAt(bar), result: null, drawTool: null,
            ticket: { ...s.ticket, side: null, entry: null, trigger: null },
          }))
          if (placed.status === 'open') toast(`${describe(placed)}.`, { fill: true, tone: placed.side === 'LONG' ? 'up' : 'down' })
          return null
        },

        // ── Order and position ────────────────────────────────────────────
        cancelOrder: () => {
          if (get().order?.status !== 'working') return
          set({ order: null, cursor: null })
          toast('Order cancelled.')
        },
        /** Drop a position whose prices can't be reached, recording nothing. */
        abandon: () => {
          if (!get().order) return
          set({ order: null, cursor: null })
          toast('Trade dropped. Nothing was recorded.')
        },
        /** Close at the current price. Returns an error message or null. */
        closePosition: ({ last, bar, blocked }) => {
          const { order } = get()
          if (order?.status !== 'open' || last == null) return null
          if (blocked) return blocked
          finish(closeTrade(order, last, 'manual', bar.time))
          return null
        },
        /** Change a stop, target, trail or pending price. Returns an error message or null. */
        amend: (patch, { last, bar, blocked }) => {
          const { order } = get()
          if (!order) return null
          if (blocked) return blocked
          const working = order.status === 'working'
          // It filled while its line was still being dragged.
          if (!working && ('entry' in patch || 'trigger' in patch)) return null
          const next = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, typeof v === 'number' && k !== 'trail' ? roundToTick(v, order.symbol) : v]))
          if ('sl' in next) next.trailed = false // placed by hand now
          const moved = 'entry' in next || 'trigger' in next
          let amended = moved ? moveOrder(order, next, last) : { ...order, ...next }
          const problem = working ? validateOrder(amended, last) ?? (moved ? tooBig(amended, last) : null) : validateExits(order, next, last)
          if (problem) return problem
          if (working) amended = fillIfBetter(amended, last, bar?.time)
          set({ order: amended })
          if (working && amended.status === 'open') toast(`${describe(amended)}.`, { fill: true, tone: amended.side === 'LONG' ? 'up' : 'down' })
          return null
        },
        dismissResult: () => set({ result: null }),

        /** New live bars for the order's symbol. */
        tickLive: ({ candles, source, contract }) => {
          const { order, cursor } = get()
          if (order?.mode !== 'live' || !candles.length) return
          if (order.source !== source) {
            if (order.source === 'sim') {
              set({ order: null, cursor: null })
              toast('Real prices are back, so your trade on simulated prices was cancelled. Nothing was recorded.', { tone: 'warn', ms: 9000 })
            }
            return
          }
          if (!samePrices(order, { source, contract })) return
          const bars = barsSince(cursor, candles)
          if (!bars.length) return
          settle(order, advanceAll(order, bars), { cursor: cursorAt(candles[candles.length - 1]) })
        },

        // ── Replay ────────────────────────────────────────────────────────
        replayClock: () => {
          const { replay } = get()
          if (!replay) return null
          // Until you step, keep the exact moment you were at, so trying a bigger candle loses nothing.
          if (replay.waiting || replay.clock) return replay.clock
          const bar = replay.candles[replay.index - 1]
          return bar ? bar.time + replay.seconds : null
        },
        startReplay: (feed, index) => {
          const { source, contract } = feed
          const { order, timeframe } = get()
          const candles = finished(feed, TIMEFRAMES[timeframe].seconds)
          if (order) {
            toast('Close your live trade before starting a replay.', { tone: 'warn' })
            return
          }
          set((s) => ({
            parked: { order: null, cursor: null, changedAt: s.changedAt },
            replay: { candles, source, contract, clock: null, seconds: TIMEFRAMES[timeframe].seconds, index: Math.max(1, Math.min(index, candles.length)), playing: false, speed: 1, waiting: false },
            result: null, ticket: { ...s.ticket, side: null, entry: null, trigger: null },
          }))
        },
        exitReplay: () => set((s) => ({
          replay: null, result: null, ...s.parked, parked: NOTHING,
          ticket: { ...s.ticket, side: null, entry: null, trigger: null },
        })),
        /** Candles for a new symbol or timeframe are in. Pick up at the same moment, showing only finished bars. */
        resumeReplay: (feed) => set((s) => {
          if (!s.replay?.waiting) return {}
          const { source, contract } = feed
          const { seconds } = TIMEFRAMES[s.timeframe]
          const candles = finished(feed, seconds)
          let index = 0
          if (candles[0].time > s.replay.clock) {
            toast('These candles don’t go back that far, so replay moved to where they start.', { tone: 'warn' })
            index = Math.min(60, candles.length)
          }
          while (index < candles.length && candles[index].time + seconds <= s.replay.clock) index++
          const replay = { ...s.replay, candles, source, contract, seconds, index: Math.max(1, index), waiting: false }
          // Coming back after a reload, a trade can only carry on against the prices it was made on.
          if (s.order && (s.replay.source !== source || s.replay.contract !== contract)) {
            toast('Your replay trade was made on prices that aren’t available now, so it was dropped.', { tone: 'warn' })
            return { replay, order: null }
          }
          return { replay }
        }),
        setReplay: (patch) => set((s) => ({ replay: s.replay && { ...s.replay, ...patch } })),
        /** Move to a bar. Going forward plays every bar in between; going back is blocked mid-trade. */
        seekReplay: (index) => {
          const { replay, order } = get()
          if (!replay || replay.waiting) return
          const target = Math.max(1, Math.min(index, replay.candles.length))
          const atEnd = target >= replay.candles.length
          if (target < replay.index && order) {
            set({ replay: { ...replay, playing: false } })
            toast('You can’t go back while an order is on.', { tone: 'warn' })
            return
          }
          if (!order || target <= replay.index) {
            set({ replay: { ...replay, clock: null, index: target, playing: replay.playing && !atEnd } })
            return
          }
          const outcome = advanceAll(order, replay.candles.slice(replay.index, target))
          settle(order, outcome, {
            replay: { ...replay, clock: null, index: outcome.trade ? replay.index + outcome.used : target, playing: replay.playing && !atEnd && !outcome.trade },
          })
        },
        stepReplay: (n) => {
          const { replay } = get()
          if (replay) get().seekReplay(replay.index + n)
        },
      }
    },
    {
      name: DESK_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({
        userId: s.userId,
        acknowledged: s.acknowledged,
        symbol: s.symbol,
        timeframe: s.timeframe,
        ...liveOrder(s),
      }),
      merge: (saved, current) => {
        const symbol = saved?.symbol ?? current.symbol
        const timeframe = TIMEFRAMES[saved?.timeframe] ? saved.timeframe : current.timeframe
        // Stay on the contract the position was opened in, even if the front month has rolled since.
        if (saved?.order?.contract) pinContract(saved.order.symbol, saved.order.contract)
        return { ...current, ...saved, symbol, timeframe, ticket: freshTicket(symbol, null), ...reopenReplay(saved) }
      },
    },
  ),
)

useDesk.subscribe((s, before) => {
  // Stamp changes to the live order, unless they came with a stamp from another tab.
  const live = (order) => (order?.mode === 'live' ? order : null)
  if (live(s.order) !== live(before.order) && s.changedAt === before.changedAt && !!s.replay === !!before.replay) {
    if (live(before.order) && !s.order) unpinContract(before.order.symbol)
    useDesk.setState({ changedAt: Math.max(Date.now(), before.changedAt + 1) })
  }
  if (s.replay !== before.replay || s.order !== before.order) {
    try {
      if (s.replay) {
        const { source, contract, seconds, speed } = s.replay
        sessionStorage.setItem(REPLAY_KEY, JSON.stringify({ userId: s.userId, symbol: s.symbol, timeframe: s.timeframe, order: s.order, source, contract, seconds, speed, clock: s.replayClock() }))
      } else if (before.replay) sessionStorage.removeItem(REPLAY_KEY)
    } catch { /* no session storage: a reload leaves replay */ }
  }
})

if (typeof window !== 'undefined') {
  // The live order is one order, whichever tab you look at it in.
  window.addEventListener('storage', (e) => {
    if (e.key !== DESK_KEY || !e.newValue) return
    let theirs
    try { theirs = JSON.parse(e.newValue).state } catch { return }
    const s = useDesk.getState()
    if (!theirs || theirs.userId !== s.userId) return
    const next = { order: theirs.order, cursor: theirs.cursor, changedAt: theirs.changedAt ?? 0 }
    if (s.replay) {
      if (next.changedAt > s.parked.changedAt) useDesk.setState({ parked: next })
    } else if (next.changedAt > s.changedAt) {
      if (next.order?.contract) pinContract(next.order.symbol, next.order.contract)
      else if (s.order) unpinContract(s.order.symbol)
      // If that tab closed the trade, show how it went here too. The trade carries the order's id, so
      // for an order that was only cancelled there is nothing to show.
      const result = next.order ? null : s.order ? { id: s.order.id } : s.result
      useDesk.setState({ ...next, ticket: next.order ? { ...s.ticket, side: null } : s.ticket, result })
    }
  })
}

export default useDesk
