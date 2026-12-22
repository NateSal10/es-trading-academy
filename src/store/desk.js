// The trading desk: what the chart is showing, the order ticket, the one order you can have on, and
// replay. A live order is saved on this device, so closing the tab doesn't lose it; when you come
// back it is checked against everything that traded in the meantime.

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  advanceAll, barsSince, closeTrade, cursorAt, placeOrder, validateExits, validateOrder,
} from '../lib/trading/engine'
import { maxContracts } from '../lib/trading/account'
import { TIMEFRAMES } from '../lib/feed/candles'
import { pinContract } from '../lib/feed/feed'
import { defaultStop, isFuture, roundToTick, shortSymbol, tickSize } from '../lib/instruments'
import { signedMoney } from '../lib/format'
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

/** The order the ticket currently describes, priced against `last`. */
export function draftOrder(ticket, symbol, last) {
  if (!ticket.side) return null
  const entry = ticket.type === 'market' ? last : ticket.entry
  if (entry == null) return null
  const d = dir(ticket.side)
  return {
    symbol, side: ticket.side, type: ticket.type, contracts: ticket.contracts,
    entry, trigger: ticket.type === 'stop_limit' ? ticket.trigger : null,
    sl: roundToTick(entry - ticket.stop * d, symbol),
    tp: roundToTick(entry + ticket.target * d, symbol),
    trail: ticket.trailOn ? ticket.trail : null,
  }
}

const describe = (order) => `${order.side === 'LONG' ? 'Bought' : 'Sold'} ${order.contracts} ${shortSymbol(order.symbol)} at ${order.entry.toFixed(2)}`

export const REASONS = {
  target: 'Target hit',
  stop: 'Stopped out',
  trail: 'Trailing stop hit',
  manual: 'Closed by hand',
}

const initial = () => ({
  symbol: 'ES=F',
  timeframe: '5m',
  ticket: freshTicket('ES=F', null),
  order: null,
  cursor: null,
  result: null,   // the trade that just finished, until dismissed
  replay: null,   // { candles, seconds, index, playing, speed, waiting, clock }
  drawTool: null, // 'hline' | 'line' | 'box'
})

const useDesk = create(
  persist(
    (set, get) => {
      const finish = (trade) => {
        useStore.getState().addTrade(trade)
        set((s) => ({
          order: null, cursor: null, result: trade,
          replay: s.replay && { ...s.replay, playing: false },
        }))
        toast(`${REASONS[trade.reason]}: ${signedMoney(trade.pnl)}`, { tone: trade.pnl > 0 ? 'up' : trade.pnl < 0 ? 'down' : 'info' })
      }

      const settle = (before, { order, trade }, patch = {}) => {
        if (trade) {
          if (before.status === 'working') toast('Your order filled.')
          set(patch)
          finish(trade)
          return
        }
        if (before.status === 'working' && order.status === 'open') toast(`${describe(order)}.`, { tone: order.side === 'LONG' ? 'up' : 'down' })
        set({ ...patch, order })
      }

      return {
        ...initial(),
        userId: null,
        /** Orders are saved per device. If someone else signs in, they start with a clean desk. */
        claim: (userId) => {
          const { userId: previous } = get()
          if (previous && previous !== userId) set({ ...initial(), acknowledged: {} })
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
        clearTicket: () => set((s) => ({ ticket: { ...s.ticket, side: null, entry: null, trigger: null } })),

        /** Move one of the draft's lines, from a chart drag or click. */
        moveDraft: (line, price, last) => {
          const { ticket, symbol } = get()
          const draft = draftOrder(ticket, symbol, last)
          if (!draft) return
          const p = roundToTick(price, symbol)
          const d = dir(ticket.side)
          const tick = tickSize(symbol)
          if (line === 'entry' && ticket.type !== 'market') get().setTicket({ entry: p })
          if (line === 'trigger') get().setTicket({ trigger: p })
          if (line === 'sl') get().setTicket({ stop: Math.max(tick, +((draft.entry - p) * d).toFixed(2)) })
          if (line === 'tp') get().setTicket({ target: Math.max(tick, +((p - draft.entry) * d).toFixed(2)) })
        },

        /**
         * Send the ticket. `bar` is the newest bar the trader can see and `last` its price.
         * Returns an error message, or null once the order is in.
         */
        submit: ({ bar, last, source = null, contract = null }) => {
          const { ticket, symbol, order, replay } = get()
          if (order) return 'You already have an order on.'
          const store = useStore.getState()
          const account = store.accounts.find((a) => a.id === store.activeAccountId)
          const draft = draftOrder(ticket, symbol, last)
          if (!draft) return 'Choose buy or sell first.'
          const problem = validateOrder(draft, last)
          if (problem) return problem
          const limit = maxContracts(account)
          if (isFuture(symbol) && draft.contracts > limit) return `This account can hold ${limit} at most.`
          const placed = placeOrder({
            ...draft, accountId: account.id, mode: replay ? 'replay' : 'live', source, contract,
          }, last, bar.time)
          set((s) => ({
            order: placed, cursor: cursorAt(bar), result: null, drawTool: null,
            ticket: { ...s.ticket, side: null, entry: null, trigger: null },
          }))
          if (placed.status === 'open') toast(`${describe(placed)}.`, { tone: placed.side === 'LONG' ? 'up' : 'down' })
          return null
        },

        // ── Order and position ────────────────────────────────────────────
        cancelOrder: () => {
          if (get().order?.status !== 'working') return
          set({ order: null, cursor: null })
          toast('Order cancelled.')
        },
        closePosition: (last, time) => {
          const { order } = get()
          if (order?.status !== 'open' || last == null) return
          finish(closeTrade(order, last, 'manual', time))
        },
        /** Change a stop, target or pending price. Returns an error message or null. */
        amend: (patch, last) => {
          const { order } = get()
          if (!order) return null
          const next = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, typeof v === 'number' && k !== 'trail' ? roundToTick(v, order.symbol) : v]))
          if (order.status === 'working') {
            // Once a stop limit has triggered it is simply a limit order waiting at its price.
            const problem = validateOrder({ ...order, ...next, type: order.triggered ? 'limit' : order.type }, last)
            if (problem) return problem
          } else {
            const problem = validateExits(order, next, last)
            if (problem) return problem
          }
          set({ order: { ...order, ...next } })
          return null
        },
        dismissResult: () => set({ result: null }),

        /** New live bars for the order's symbol. */
        tickLive: ({ candles, source }) => {
          const { order, cursor } = get()
          if (order?.mode !== 'live' || !candles.length) return
          if (order.source !== source) {
            if (order.source === 'sim') {
              set({ order: null, cursor: null })
              toast('Real prices are back, so your trade on simulated prices was cancelled. Nothing was recorded.', { tone: 'warn', ms: 9000 })
            }
            return
          }
          const bars = barsSince(cursor, candles)
          if (!bars.length) return
          settle(order, advanceAll(order, bars), { cursor: cursorAt(candles[candles.length - 1]) })
        },

        // ── Replay ────────────────────────────────────────────────────────
        replayClock: () => {
          const { replay } = get()
          if (!replay) return null
          if (replay.waiting) return replay.clock
          const bar = replay.candles[replay.index - 1]
          return bar ? bar.time + replay.seconds : null
        },
        startReplay: (candles, index) => {
          const { order, timeframe } = get()
          if (order) {
            toast('Close your live trade before starting a replay.', { tone: 'warn' })
            return
          }
          set((s) => ({
            replay: { candles, seconds: TIMEFRAMES[timeframe].seconds, index: Math.max(1, Math.min(index, candles.length)), playing: false, speed: 1, waiting: false },
            result: null, ticket: { ...s.ticket, side: null, entry: null, trigger: null },
          }))
        },
        exitReplay: () => set((s) => ({
          replay: null, result: null, order: s.order?.mode === 'replay' ? null : s.order, cursor: null,
          ticket: { ...s.ticket, side: null, entry: null, trigger: null },
        })),
        /** Candles for a new symbol or timeframe are in. Pick up at the same moment, showing only finished bars. */
        resumeReplay: (candles) => set((s) => {
          if (!s.replay?.waiting) return {}
          const { seconds } = TIMEFRAMES[s.timeframe]
          let index = 0
          if (candles[0].time > s.replay.clock) {
            toast('These candles don’t go back that far, so replay moved to where they start.', { tone: 'warn' })
            index = Math.min(60, candles.length)
          }
          while (index < candles.length && candles[index].time + seconds <= s.replay.clock) index++
          return { replay: { ...s.replay, candles, seconds, index: Math.max(1, index), waiting: false } }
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
            set({ replay: { ...replay, index: target, playing: replay.playing && !atEnd } })
            return
          }
          const outcome = advanceAll(order, replay.candles.slice(replay.index, target))
          settle(order, outcome, {
            replay: { ...replay, index: outcome.trade ? replay.index + outcome.used : target, playing: replay.playing && !atEnd && !outcome.trade },
          })
        },
        stepReplay: (n) => {
          const { replay } = get()
          if (replay) get().seekReplay(replay.index + n)
        },
      }
    },
    {
      name: 'tradeforge-desk',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        userId: s.userId,
        acknowledged: s.acknowledged,
        symbol: s.symbol,
        timeframe: s.timeframe,
        order: s.order?.mode === 'live' ? s.order : null,
        cursor: s.order?.mode === 'live' ? s.cursor : null,
      }),
      merge: (saved, current) => {
        const symbol = saved?.symbol ?? current.symbol
        const timeframe = TIMEFRAMES[saved?.timeframe] ? saved.timeframe : current.timeframe
        // Stay on the contract the position was opened in, even if the front month has rolled since.
        if (saved?.order?.contract) pinContract(saved.order.symbol, saved.order.contract)
        return { ...current, ...saved, symbol, timeframe, ticket: freshTicket(symbol, null) }
      },
    },
  ),
)

export default useDesk
