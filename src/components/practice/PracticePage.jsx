import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eraser, Magnet, Minus, Pencil, Play, Square } from 'lucide-react'
import '../../styles/practice.css'
import useStore from '../../store'
import useDesk, { draftOrder } from '../../store/desk'
import { toast } from '../../store/toast'
import { useRetry } from '../../lib/feed/feed'
import { TIMEFRAME_KEYS } from '../../lib/feed/candles'
import { ema, rsi, vwap } from '../../lib/indicators'
import { fairValueGaps, liquidityLevels, openingBoxes, orderBlocks } from '../../lib/chart/zones'
import { KILL_ZONES, SESSIONS, sessionRuns } from '../../lib/market'
import { isFuture, shortSymbol } from '../../lib/instruments'
import { signedMoney } from '../../lib/format'
import { etParts, etToUnix } from '../../lib/time'
import { profit } from '../../lib/trading/engine'
import { isBusy } from '../../lib/hooks'
import Chart from '../chart/Chart'
import { useSummary } from '../accounts/useSummary'
import { useDeskPrices } from './useDeskPrices'
import SymbolMenu from './SymbolMenu'
import Layers from './Layers'
import ReplayBar from './ReplayBar'
import SidePanel from './SidePanel'

const TOOLS = [
  { id: 'hline', label: 'Horizontal line', icon: Minus },
  { id: 'line', label: 'Trend line', icon: Pencil },
  { id: 'box', label: 'Box', icon: Square },
]

export default function PracticePage() {
  const desk = useDeskPrices()
  const { symbol, timeframe, seconds, replay, feed, candles, last } = desk
  const order = useDesk((s) => s.order)
  const ticket = useDesk((s) => s.ticket)
  const drawTool = useDesk((s) => s.drawTool)
  const allDrawings = useStore((s) => s.drawings)
  const magnet = useStore((s) => s.magnet)
  const summary = useSummary()
  const retry = useRetry(symbol, timeframe)
  const [dragged, setDragged] = useState(null)
  const { setTimeframe, setDrawTool } = useDesk.getState()

  const drawings = useMemo(() => allDrawings.filter((d) => d.symbol === symbol), [allDrawings, symbol])
  const studies = useStudies(candles, symbol)
  const zones = useZones(candles, seconds)
  const lines = useMemo(() => orderLines({ order, ticket, symbol, last, dragged }), [order, ticket, symbol, last, dragged])

  useReplayClock()
  useShortcuts(last)

  // Orders on one symbol can't be edited against another symbol's chart.
  const onLineDrag = useCallback((id, price) => {
    if (useDesk.getState().order) setDragged({ id, price })
    else useDesk.getState().moveDraft(id, price, last)
  }, [last])
  const onLineDrop = useCallback((id, price) => {
    setDragged(null)
    const { order: current, amend } = useDesk.getState()
    if (!current) return
    let patch = { [id]: price }
    if (id === 'entry') {
      // Carry the stop and target along with the entry.
      const by = price - current.entry
      patch = { entry: price, sl: current.sl + by, tp: current.tp + by }
    }
    const problem = amend(patch, last)
    if (problem) toast(problem, { tone: 'warn' })
  }, [last])

  const draw = useCallback((drawing) => {
    useStore.getState().addDrawing({ symbol, ...drawing })
    useDesk.getState().setDrawTool(null)
  }, [symbol])
  const clearDrawings = () => {
    const before = useStore.getState().drawings
    useStore.getState().setDrawings(before.filter((d) => d.symbol !== symbol))
    toast('Drawings cleared.', { action: { label: 'Undo', run: () => useStore.getState().setDrawings(before) } })
  }

  const beginReplay = () => useDesk.getState().startReplay(feed.candles, replayStart(feed.candles, seconds))

  return (
    <main className="desk">
      <h1 className="sr-only">Practice</h1>
      <div className="toolbar">
        <SymbolMenu symbol={symbol} last={last} />
        <div className="timeframes" role="radiogroup" aria-label="Timeframe">
          {TIMEFRAME_KEYS.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={t === timeframe} onClick={() => setTimeframe(t)}>{t}</button>
          ))}
        </div>
        <Layers seconds={seconds} />
        <div className="tools" role="group" aria-label="Drawing">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="icon-btn" aria-label={t.label} title={t.label} aria-pressed={drawTool === t.id} onClick={() => setDrawTool(t.id)}><t.icon size={17} /></button>
          ))}
          <button type="button" className="icon-btn" aria-label="Snap to candle prices" title="Snap to candle prices" aria-pressed={magnet} onClick={() => useStore.getState().toggleMagnet()}><Magnet size={17} /></button>
          {drawings.length > 0 && <button type="button" className="icon-btn" aria-label="Clear drawings" title="Clear drawings" onClick={clearDrawings}><Eraser size={17} /></button>}
        </div>
        <div className="toolbar-end">
          {desk.simulated && <span className="tag" title="Market data couldn’t be reached, so these prices are made up.">Simulated prices</span>}
          {feed.stale && !replay && <span className="tag">Reconnecting</span>}
          {!replay && <button type="button" className="btn btn-small" disabled={!feed.candles.length} onClick={beginReplay}><Play size={14} />Replay</button>}
        </div>
      </div>

      <div className="desk-main">
        <div className="chart-column">
          <Chart
            candles={candles} seconds={seconds} viewKey={`${symbol}|${timeframe}|${replay ? 'replay' : 'live'}`}
            label={`${shortSymbol(symbol)} ${timeframe} chart`}
            studies={studies} zones={zones} lines={lines} onLineDrag={onLineDrag} onLineDrop={onLineDrop}
            drawings={drawings} tool={drawTool} magnet={magnet} onDraw={draw}
            onDrawingChange={useStore.getState().updateDrawing} onDrawingRemove={useStore.getState().removeDrawing}
            overlay={!candles.length && <ChartState feed={feed} symbol={symbol} retry={retry} replaying={!!replay} />}
          />
          {replay && <ReplayBar replay={replay} seconds={seconds} />}
        </div>
        <SidePanel desk={desk} summary={summary} />
      </div>
    </main>
  )
}

function ChartState({ feed, symbol, retry, replaying }) {
  if (feed.status !== 'error') return <div className="chart-state"><p>Loading {shortSymbol(symbol)}…</p></div>
  return (
    <div className="chart-state">
      <p>{feed.missing ? `No prices found for ${shortSymbol(symbol)}. Check the ticker.` : `Prices for ${shortSymbol(symbol)} couldn’t be loaded.`}</p>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={retry}>Try again</button>
        {replaying && <button type="button" className="btn" onClick={() => useDesk.getState().exitReplay()}>Leave replay</button>}
      </div>
    </div>
  )
}

/** Begin at the last New York open that has some history before it and some price action after. */
function replayStart(candles, seconds) {
  if (seconds >= 14400) return Math.max(30, Math.floor(candles.length * 0.6))
  const lastBar = candles[candles.length - 1]
  const days = [...new Set(candles.map((c) => etParts(c.time).date))].reverse()
  for (const day of days) {
    const open = etToUnix(day, 570)
    if (lastBar.time - open < 4 * 3600) continue
    const index = candles.findIndex((c) => c.time >= open)
    if (index > 30 && etParts(candles[index].time).date === day) return index
  }
  return Math.floor(candles.length * 0.6)
}

function useReplayClock() {
  const playing = useDesk((s) => !!s.replay?.playing && !s.replay.waiting)
  const speed = useDesk((s) => s.replay?.speed)
  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => useDesk.getState().stepReplay(1), 500 / speed)
    return () => clearInterval(id)
  }, [playing, speed])
  // Leaving the page pauses the tape rather than letting it run unseen.
  useEffect(() => () => useDesk.getState().setReplay({ playing: false }), [])
}

function useShortcuts(last) {
  useEffect(() => {
    const onKey = (e) => {
      if (isBusy(e)) return
      const desk = useDesk.getState()
      const onButton = e.target.closest?.('button, a')
      const step = e.shiftKey ? 5 : 1
      if (desk.replay && e.key === ' ' && !onButton) { e.preventDefault(); desk.setReplay({ playing: !desk.replay.playing }) }
      else if (desk.replay && e.key === 'ArrowRight' && !e.target.closest?.('[role=radiogroup]')) { e.preventDefault(); desk.stepReplay(step) }
      else if (desk.replay && e.key === 'ArrowLeft' && !e.target.closest?.('[role=radiogroup]')) { e.preventDefault(); desk.stepReplay(-step) }
      else if (e.key === 'Escape') { if (desk.drawTool) desk.setDrawTool(null); else if (desk.ticket.side) desk.clearTicket() }
      else if (!desk.order && last != null && e.key.toLowerCase() === 'b') desk.setSide('LONG', last)
      else if (!desk.order && last != null && e.key.toLowerCase() === 's') desk.setSide('SHORT', last)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])
}

function useStudies(candles, symbol) {
  const on = useStore((s) => s.indicators)
  return useMemo(() => {
    const closes = candles.map((c) => c.close)
    return [
      on.volume && { id: 'volume', kind: 'volume', label: 'Volume' },
      on.vwap && { id: 'vwap', kind: 'line', label: 'VWAP', color: 'ochre', values: vwap(candles, { futures: isFuture(symbol) }) },
      on.ema9 && { id: 'ema9', kind: 'line', label: 'EMA 9', color: 'green', values: ema(closes, 9) },
      on.ema21 && { id: 'ema21', kind: 'line', label: 'EMA 21', color: 'violet', values: ema(closes, 21) },
      on.ema50 && { id: 'ema50', kind: 'line', label: 'EMA 50', color: 'ink2', values: ema(closes, 50) },
      on.rsi && { id: 'rsi', kind: 'rsi', label: 'RSI 14', color: 'violet', values: rsi(closes, 14) },
    ].filter(Boolean)
  }, [candles, on, symbol])
}

function useZones(candles, seconds) {
  const layers = useStore((s) => s.layers)
  const sessions = useStore((s) => s.sessions)
  const openingBox = useStore((s) => s.openingBox)
  return useMemo(() => {
    const zones = { bands: [], boxes: [], levels: [] }
    if (layers.fvg) zones.boxes.push(...fairValueGaps(candles).map((z) => ({ ...z, label: 'Gap' })))
    if (layers.ob) zones.boxes.push(...orderBlocks(candles).map((z) => ({ ...z, label: 'Order block', outline: true })))
    if (layers.liq) zones.levels.push(...liquidityLevels(candles).map((z) => ({ ...z, label: z.side === 'up' ? 'Lows' : 'Highs' })))
    if (openingBox && seconds <= 900) zones.boxes.push(...openingBoxes(candles).map((z) => ({ ...z, label: '8:00 range', outline: true })))
    if (seconds <= 3600) {
      const alphas = { asia: 0.035, london: 0.065, ny: 0.1 }
      for (const [id, session] of Object.entries(SESSIONS)) {
        if (!sessions[id] && !sessions[`${id}HL`]) continue
        const runs = sessionRuns(candles, session)
        if (sessions[id]) zones.bands.push(...runs.map((r) => ({ start: r.start, end: r.end + seconds, alpha: alphas[id], label: session.label })))
        const latest = runs.at(-1)
        if (sessions[`${id}HL`] && latest) {
          zones.levels.push(
            { price: latest.high, start: latest.start, label: `${session.label} high` },
            { price: latest.low, start: latest.start, label: `${session.label} low` },
          )
        }
      }
      if (sessions.killZones) {
        for (const zone of KILL_ZONES) {
          zones.bands.push(...sessionRuns(candles, zone).map((r) => ({ start: r.start, end: r.end + seconds, label: zone.label, strip: true })))
        }
      }
    }
    return zones
  }, [candles, seconds, layers, sessions, openingBox])
}

/** The horizontal lines for whatever order is on the chart: a draft, a waiting order, or a position. */
function orderLines({ order, ticket, symbol, last, dragged }) {
  if (order && order.symbol !== symbol) return []
  const source = order ?? draftOrder(ticket, symbol, last)
  if (!source || !Number.isFinite(source.sl) || !Number.isFinite(source.tp) || !Number.isFinite(source.entry)) return []
  let o = source
  if (order && dragged) {
    const by = dragged.price - order.entry
    o = dragged.id === 'entry' ? { ...order, entry: dragged.price, sl: order.sl + by, tp: order.tp + by } : { ...order, [dragged.id]: dragged.price }
  }
  const working = o.status !== 'open'
  const verb = o.side === 'LONG' ? 'Buy' : 'Sell'
  const tone = o.side === 'LONG' ? 'up' : 'down'
  const lines = [
    { id: 'tp', price: o.tp, label: `Target ${signedMoney(profit(o, o.tp), { cents: false })}`, tone: 'up', dashed: working, draggable: true },
    { id: 'sl', price: o.sl, label: `Stop ${signedMoney(profit(o, o.sl), { cents: false })}`, tone: 'down', dashed: working, draggable: true },
  ]
  if (o.type === 'stop_limit' && working && !o.triggered && Number.isFinite(o.trigger)) lines.push({ id: 'trigger', price: o.trigger, label: 'Trigger', tone: 'ink', dashed: true, draggable: true })
  lines.push(working
    ? { id: 'entry', price: o.entry, label: o.type === 'market' ? verb : `${verb} ${o.type === 'stop' ? 'stop' : 'limit'}`, tone, dashed: true, draggable: o.type !== 'market' }
    : { id: 'entry', price: o.entry, label: o.side === 'LONG' ? 'Long' : 'Short', tone: 'ink' })
  return lines
}
