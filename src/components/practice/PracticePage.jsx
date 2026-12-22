import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Eraser, History, Magnet, Minus, Pencil, Slash, Square } from 'lucide-react'
import '../../styles/practice.css'
import useStore from '../../store'
import useDesk, { draftOrder } from '../../store/desk'
import { toast } from '../../store/toast'
import { useRetry } from '../../lib/feed/feed'
import { TIMEFRAME_KEYS } from '../../lib/feed/candles'
import { ema, rsi, vwap } from '../../lib/indicators'
import { fairValueGaps, liquidityLevels, openingBoxes, orderBlocks } from '../../lib/chart/zones'
import { KILL_ZONES, marketStatus, SESSIONS, sessionRuns } from '../../lib/market'
import { isFuture, roundToTick, shortSymbol, tickSize } from '../../lib/instruments'
import { duration, signedMoney } from '../../lib/format'
import { etParts, etToUnix } from '../../lib/time'
import { expectedFill, moveOrder, profit } from '../../lib/trading/engine'
import { catchFocus, isBusy, PHONE, releaseFocus, useMedia, useNow, useShortcutsOn } from '../../lib/hooks'
import Chart from '../chart/Chart'
import { useSummary } from '../accounts/useSummary'
import { useDeskPrices } from './useDeskPrices'
import Popover from '../ui/Popover'
import { Segmented, Select } from '../ui/fields'
import Indicators from './Indicators'
import SymbolMenu from './SymbolMenu'
import ReplayBar from './ReplayBar'
import SidePanel from './SidePanel'

const FRAMES = TIMEFRAME_KEYS.map((t) => ({ value: t, label: t }))
const TOOLS = [
  { id: 'hline', label: 'Horizontal line', icon: Minus },
  { id: 'line', label: 'Trend line', icon: Slash },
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
  const zones = useZones(candles, seconds, isFuture(symbol))
  const lines = useMemo(() => orderLines({ order, ticket, symbol, last, dragged }), [order, ticket, symbol, last, dragged])

  useReplayClock()
  useShortcuts()

  // The ticket may hold a level picked on simulated prices, or on another contract month.
  const { source, contract } = desk
  const pricedOn = useRef(null)
  useEffect(() => {
    if (last == null) return
    const now = `${symbol} ${source} ${contract}`
    if (pricedOn.current?.startsWith(`${symbol} `) && pricedOn.current !== now) useDesk.getState().repriceTicket(last)
    pricedOn.current = now
  }, [symbol, source, contract, last])

  // Orders on one symbol can't be edited against another symbol's chart.
  const onLineDrag = useCallback((id, price) => {
    const { order: current } = useDesk.getState()
    if (current) setDragged({ id, price: roundToTick(price, current.symbol) })
    else useDesk.getState().moveDraft(id, price, last)
  }, [last])
  const onLineDrop = useCallback((id, price) => {
    setDragged(null)
    const { order: current, amend } = useDesk.getState()
    if (!current) return
    const problem = amend({ [id]: price }, desk)
    if (problem) toast(problem, { tone: 'warn' })
  }, [desk])

  const draw = useCallback((drawing) => {
    useStore.getState().addDrawing({ symbol, ...drawing })
    useDesk.getState().setDrawTool(null)
  }, [symbol])
  const removeDrawing = useCallback((id) => {
    const gone = useStore.getState().drawings.filter((d) => d.id === id)
    useStore.getState().removeDrawings([id])
    toast('Drawing deleted.', { action: { label: 'Undo', run: () => useStore.getState().restoreDrawings(gone) } })
  }, [])
  const clearDrawings = () => {
    const cleared = drawings
    useStore.getState().removeDrawings(cleared.map((d) => d.id))
    toast('Drawings cleared.', { action: { label: 'Undo', run: () => useStore.getState().restoreDrawings(cleared) } })
  }

  const beginReplay = () => {
    useDesk.getState().startReplay(feed, replayStart(feed.candles, seconds))
    catchFocus(() => document.querySelector('.replay-play'))
  }

  const phone = useMedia(PHONE)
  const frame = (t) => { setTimeframe(t); releaseFocus() }
  // On a phone the icon says it, so everything fits on one row.
  const named = (Icon, word) => (phone ? <Icon size={19} /> : word)
  const picked = TOOLS.find((t) => t.id === drawTool)

  return (
    <main className="desk" data-replay={!!replay || undefined}>
      <h1 className="sr-only">Practice</h1>
      <div className="toolbar">
        <SymbolMenu symbol={symbol} last={last} />
        {phone
          ? <div className="timeframe-menu"><Select label="Timeframe" hideLabel value={timeframe} options={FRAMES} onChange={frame} /></div>
          : <Segmented className="timeframes" label="Timeframe" value={timeframe} options={FRAMES} onChange={frame} />}
        <div className="toolbar-end">
          {desk.simulated && (
            <Popover label="About simulated prices" className="btn btn-small" align="end" button={<>Simulated<span className="wide-only"> prices</span></>}>
              <p>Market data couldn’t be reached, so these prices are made up. The app keeps looking for real ones and switches over by itself. A live trade that’s still open then is cancelled.</p>
            </Popover>
          )}
          {feed.stale && !replay && <span className="small quiet">Reconnecting…</span>}
          {!replay && !desk.simulated && !feed.stale && isFuture(symbol) && <Market />}
          <Indicators seconds={seconds} futures={isFuture(symbol)} button={named(Activity, 'Indicators')} />
          <Popover label={picked ? `Draw: ${picked.label.toLowerCase()} picked` : 'Draw'} button={named(Pencil, 'Draw')} className={`btn btn-small btn-plain${picked ? ' btn-on' : ''}`} align="end">
            {(close) => (
              <>
                {TOOLS.map((t) => <button key={t.id} type="button" className="menu-item" aria-pressed={drawTool === t.id} onClick={() => { setDrawTool(t.id); close() }}><t.icon size={17} />{t.label}</button>)}
                <div className="menu-divider" />
                <button type="button" className="menu-item" aria-pressed={magnet} onClick={() => useStore.getState().toggleMagnet()}><Magnet size={17} />Snap to candle prices</button>
                {drawings.length > 0 && <button type="button" className="menu-item" onClick={() => { clearDrawings(); close() }}><Eraser size={17} />Clear drawings</button>}
              </>
            )}
          </Popover>
          {!replay && <button type="button" className="btn btn-small btn-plain" aria-label="Replay" title="Replay an earlier day" data-start-replay disabled={!feed.candles.length} onClick={beginReplay}>{named(History, 'Replay')}</button>}
        </div>
      </div>

      <div className="desk-main">
        <div className="chart-column">
          <Chart
            candles={candles} seconds={seconds} viewKey={`${symbol}|${timeframe}|${replay ? 'replay' : 'live'}`}
            label={`${shortSymbol(symbol)} ${timeframe} chart`}
            studies={studies} zones={zones} lines={lines} onLineDrag={onLineDrag} onLineDrop={onLineDrop}
            drawings={drawings} tool={drawTool} magnet={magnet} onDraw={draw}
            onDrawingChange={useStore.getState().updateDrawing} onDrawingRemove={removeDrawing} tick={tickSize(symbol)}
            overlay={!candles.length && <ChartState feed={feed} symbol={symbol} retry={retry} replaying={!!replay} />}
          />
          {replay && <ReplayBar replay={replay} seconds={seconds} />}
        </div>
        <SidePanel desk={desk} summary={summary} onReplay={beginReplay} />
      </div>
    </main>
  )
}

function Market() {
  const status = marketStatus(useNow(30000))
  return <span className="market small quiet num" title={`${status.nextLabel} in ${duration(status.minutesLeft)}`}>{status.label}</span>
}

function ChartState({ feed, symbol, retry, replaying }) {
  if (feed.status !== 'error') return <div className="chart-state"><p>Loading {shortSymbol(symbol)}…</p></div>
  return (
    <div className="chart-state">
      <p>{feed.missing ? `No prices found for ${shortSymbol(symbol)}. Check the ticker.` : `Prices for ${shortSymbol(symbol)} couldn’t be loaded.`}</p>
      <div className="modal-actions">
        {feed.missing
          ? <button type="button" className="btn" onClick={() => document.querySelector('.symbol-button')?.click()}>Change symbol</button>
          : <button type="button" className="btn" onClick={retry}>Try again</button>}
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

function useShortcuts() {
  const letters = useShortcutsOn()
  useEffect(() => {
    const onKey = (e) => {
      if (isBusy(e)) return
      const desk = useDesk.getState()
      if (!letters && e.key !== 'Escape') return
      const onButton = e.target.closest?.('button, a')
      const step = e.shiftKey ? 5 : 1
      if (desk.replay && e.key === ' ' && !onButton) { e.preventDefault(); desk.setReplay({ playing: !desk.replay.playing }) }
      else if (desk.replay && e.key === 'ArrowRight' && !e.target.closest?.('[role=radiogroup]')) { e.preventDefault(); desk.stepReplay(step) }
      else if (desk.replay && e.key === 'ArrowLeft' && !e.target.closest?.('[role=radiogroup]')) { e.preventDefault(); desk.stepReplay(-step) }
      else if (e.key === 'Escape') { if (desk.drawTool) desk.setDrawTool(null); else if (desk.ticket.side) desk.clearTicket() }
      // Press the button on screen, so a key can never do what the page wouldn't let you click.
      else if (/^[bs]$/i.test(e.key)) document.querySelector(`.side-panel [data-shortcut=${e.key.toLowerCase()}]`)?.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [letters])
}

function useStudies(candles, symbol) {
  const on = useStore((s) => s.indicators)
  return useMemo(() => {
    const closes = candles.map((c) => c.close)
    return [
      on.volume && { id: 'volume', kind: 'volume', label: 'Volume' },
      on.vwap && { id: 'vwap', kind: 'line', label: 'VWAP', color: 'amber', values: vwap(candles, { futures: isFuture(symbol) }) },
      on.ema9 && { id: 'ema9', kind: 'line', label: 'EMA 9', color: 'azure', values: ema(closes, 9) },
      on.ema21 && { id: 'ema21', kind: 'line', label: 'EMA 21', color: 'violet', values: ema(closes, 21) },
      on.ema50 && { id: 'ema50', kind: 'line', label: 'EMA 50', color: 'ink2', values: ema(closes, 50) },
      on.rsi && { id: 'rsi', kind: 'rsi', label: 'RSI 14', color: 'ink', values: rsi(closes, 14) },
    ].filter(Boolean)
  }, [candles, on, symbol])
}

function useZones(candles, seconds, futures) {
  const layers = useStore((s) => s.layers)
  const sessions = useStore((s) => s.sessions)
  const openingBox = useStore((s) => s.openingBox)
  return useMemo(() => {
    const zones = { bands: [], boxes: [], levels: [] }
    if (layers.fvg) zones.boxes.push(...fairValueGaps(candles).map((z) => ({ ...z, label: 'Gap' })))
    if (layers.ob) {
      const blocks = orderBlocks(candles)
      // Name only the newest on each side; the colour says what the others are.
      zones.boxes.push(...blocks.map((z, i) => ({ ...z, label: blocks.findLastIndex((b) => b.side === z.side) === i ? 'Order block' : null, outline: true })))
    }
    if (layers.liq) zones.levels.push(...liquidityLevels(candles).map((z) => ({ ...z, label: z.side === 'up' ? 'Lows' : 'Highs' })))
    if (openingBox && seconds <= 900) zones.boxes.push(...openingBoxes(candles).map((z) => ({ ...z, label: '8:00 range', outline: true })))
    if (seconds <= 3600) {
      for (const [id, session] of Object.entries(SESSIONS)) {
        const shade = sessions[id] && futures // stocks only trade in one session, so there is nothing to tell apart
        if (!shade && !sessions[`${id}HL`]) continue
        const runs = sessionRuns(candles, session)
        if (shade) zones.bands.push(...runs.map((r) => ({ start: r.start, end: r.end + seconds, color: session.color, label: session.label })))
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
  }, [candles, seconds, futures, layers, sessions, openingBox])
}

/** The horizontal lines for whatever order is on the chart: a draft, a waiting order, or a position. */
function orderLines({ order, ticket, symbol, last, dragged }) {
  if (order && order.symbol !== symbol) return []
  const source = order ?? draftOrder(ticket, symbol, last)
  if (!source || !Number.isFinite(source.sl) || !Number.isFinite(source.tp) || !Number.isFinite(source.entry)) return []
  let o = source
  if (order && dragged && !(dragged.id === 'entry' && order.status === 'open')) {
    const patch = { [dragged.id]: dragged.price }
    o = dragged.id === 'entry' || dragged.id === 'trigger' ? moveOrder(order, patch, last ?? order.entry) : { ...order, ...patch }
  }
  const working = o.status !== 'open'
  const verb = o.side === 'LONG' ? 'Buy' : 'Sell'
  const tone = o.side === 'LONG' ? 'up' : 'down'
  const filled = { ...o, entry: expectedFill(o, last ?? o.entry) } // what it is worth if it fills where it should
  const lines = [
    { id: 'tp', price: o.tp, label: `Target ${signedMoney(profit(filled, o.tp), { cents: false })}`, tone: 'up', dashed: working, draggable: true },
    { id: 'sl', price: o.sl, label: `Stop ${signedMoney(profit(filled, o.sl), { cents: false })}`, tone: 'down', dashed: working, draggable: true },
  ]
  if (o.type === 'stop_limit' && working && !o.triggered && Number.isFinite(o.trigger)) lines.push({ id: 'trigger', price: o.trigger, label: 'Trigger', tone: 'ink', dashed: true, draggable: true })
  lines.push(working
    ? { id: 'entry', price: o.entry, label: o.type === 'market' ? verb : `${verb} ${o.type === 'stop' ? 'stop' : 'limit'}`, tone, dashed: true, draggable: o.type !== 'market' }
    : { id: 'entry', price: o.entry, label: o.side === 'LONG' ? 'Long' : 'Short', tone: 'ink' })
  return lines
}
