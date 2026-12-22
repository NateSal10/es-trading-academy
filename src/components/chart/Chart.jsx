// The price chart, shared by Practice and Backtest. It draws what it is given and reports what the
// person does to it; it holds no trading rules of its own.
//
// Bars are handed to lightweight-charts with their Eastern wall-clock time, so its own day breaks
// and labels land on Eastern days. `Timeline` keeps the real timestamps alongside.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, HistogramSeries, LineSeries, LineStyle,
} from 'lightweight-charts'
import { etOffset, formatET } from '../../lib/time'
import { token, useTheme } from '../../lib/theme'
import { price as formatPrice, signed } from '../../lib/format'
import { Timeline } from '../../lib/chart/timeline'
import { dragDrawing, hitDrawing, Layer, paintDrawings, paintEdges, paintZoneLabels, paintZones } from '../../lib/chart/layer'

const GRAB = 7
const wall = (time) => time + etOffset(time)
const forced = window.matchMedia('(forced-colors: active)')
const TOKENS = { ground: 'ground', ink: 'ink', ink2: 'ink-2', rule: 'rule', ruleStrong: 'rule-strong', up: 'up', down: 'down', upFill: 'up-fill', downFill: 'down-fill', amber: 'amber', azure: 'azure', violet: 'violet' }
const readColors = () => Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, token(v)]))

/** Send only what changed: appending or updating the last bar is far cheaper than a full reload. */
function sync(series, previous, next) {
  const n = next.length
  const p = previous?.length ?? 0
  const settled = (a, b) => a.time === b.time && a.close === b.close
  const appendOnly = p > 1 && n >= p && n - p <= 5 && next[0].time === previous[0].time && next[p - 1].time === previous[p - 1].time
    && settled(next[p - 2], previous[p - 2])
  if (appendOnly) for (let i = p - 1; i < n; i++) series.update(next[i])
  else series.setData(next)
}

/**
 * props:
 *   candles, seconds        bars to draw and their size
 *   viewKey                 changing it jumps back to the newest bars
 *   studies                 [{ id, kind: 'line'|'volume'|'rsi', label, values }]
 *   zones                   { bands, boxes, levels }
 *   lines                   [{ id, price, label, tone, draggable }] horizontal order lines
 *   onLineDrag(id, price)   while dragging; onLineDrop(id, price) when let go
 *   markers, focus          backtest entries and exits, and a time range to show
 *   tick                    smallest price move, for the crosshair
 *   drawings, tool, magnet, onDraw, onDrawingChange, onDrawingRemove
 */
export default function Chart({
  candles, seconds, viewKey, studies = [], zones, lines = [], onLineDrag, onLineDrop, markers, focus,
  drawings, tool, magnet, onDraw, onDrawingChange, onDrawingRemove, label = 'Price chart', overlay, tick = 0.25,
}) {
  const theme = useTheme()
  const [api, setApi] = useState(null)
  const [hover, setHover] = useState(null)
  const [selected, setSelected] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [dragLabel, setDragLabel] = useState(null)
  const timeline = useMemo(() => new Timeline(candles.map((c) => c.time), seconds), [candles, seconds])

  // ── Create and destroy ───────────────────────────────────────────────────
  const mount = useCallback((node) => {
    if (!node) return
    const chart = createChart(node, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, fontFamily: "'Hanken Grotesk Variable', sans-serif", fontSize: 12, attributionLogo: false, panes: { enableResize: true } },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { rightOffset: 6, minBarSpacing: 0.6, allowBoldLabels: false },
      rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.14 } },
    })
    const series = chart.addSeries(CandlestickSeries, { borderVisible: false })
    const zoneLayer = new Layer(paintZones, 'bottom')
    const labelLayer = new Layer(paintZoneLabels, 'top')
    const drawingLayer = new Layer(paintDrawings, 'top')
    const edgeLayer = new Layer(paintEdges, 'top')
    series.attachPrimitive(zoneLayer)
    series.attachPrimitive(labelLayer)
    series.attachPrimitive(drawingLayer)
    series.attachPrimitive(edgeLayer)
    const marks = createSeriesMarkers(series, [], { zOrder: 'aboveSeries' })
    chart.subscribeCrosshairMove((p) => setHover(p.time == null || !p.point ? null : p.time))
    setApi({ chart, series, edgeLayer, labelLayer, zoneLayer, drawingLayer, marks, node, extra: new Map(), priceLines: new Map() })
    return () => {
      setApi(null)
      chart.remove()
    }
  }, [])

  // ── Colours ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!api) return
    const c = readColors()
    api.chart.applyOptions({
      layout: { textColor: c.ink2, panes: { separatorColor: c.rule, separatorHoverColor: c.rule } },
      grid: { vertLines: { visible: false }, horzLines: { color: `${c.rule}88` } },
      crosshair: { vertLine: { color: c.ruleStrong, labelBackgroundColor: c.ink }, horzLine: { color: c.ruleStrong, labelBackgroundColor: c.ink } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
    })
    api.series.applyOptions({
      upColor: c.up, wickUpColor: c.up, downColor: c.down, wickDownColor: c.down,
      priceLineColor: c.ink2,
    })
  }, [api, theme])

  useEffect(() => {
    if (!api) return
    const intraday = seconds < 86400
    const zone = { timeZone: 'UTC' }
    api.chart.applyOptions({
      timeScale: {
        timeVisible: intraday, secondsVisible: false,
        // kind: 0 year, 1 month, 2 day, 3 and 4 time of day
        tickMarkFormatter: (time, kind) => {
          const options = kind === 0 ? { year: 'numeric' } : kind === 1 ? { month: 'short' } : kind === 2 ? { month: 'short', day: 'numeric' } : { hour: 'numeric', minute: '2-digit' }
          return new Date(time * 1000).toLocaleString('en-US', { ...zone, ...options })
        },
      },
      localization: {
        timeFormatter: (time) => new Date(time * 1000).toLocaleString('en-US', {
          ...zone, weekday: 'short', month: 'short', day: 'numeric', ...(intraday && { hour: 'numeric', minute: '2-digit' }),
        }),
      },
    })
  }, [api, seconds])

  useEffect(() => {
    // Only show prices that can trade: the crosshair can sit between two.
    api?.series.applyOptions({ priceFormat: { type: 'custom', minMove: tick, formatter: (p) => formatPrice(Math.round(p / tick) * tick) } })
  }, [api, tick])

  // ── Bars ─────────────────────────────────────────────────────────────────
  const bars = useMemo(() => candles.map((c) => ({ time: wall(c.time), open: c.open, high: c.high, low: c.low, close: c.close })), [candles])
  const sent = useRef({}) // what the chart is currently showing: { api, view, bars }
  useEffect(() => {
    if (!api) return
    const before = sent.current
    const fresh = before.api !== api || before.view !== viewKey
    sync(api.series, fresh ? null : before.bars, bars)
    sent.current = { api, view: bars.length ? viewKey : null, bars }
    if (fresh && bars.length) {
      const count = Math.min(bars.length, Math.max(40, Math.round(api.node.clientWidth / 8)))
      api.chart.priceScale('right').applyOptions({ autoScale: true })
      api.chart.timeScale().setVisibleLogicalRange({ from: bars.length - count, to: bars.length + 6 })
    }
  }, [api, bars, viewKey])

  // ── Studies ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!api) return
    const c = readColors()
    const wanted = new Set(studies.map((s) => s.id))
    for (const [id, s] of api.extra) {
      if (wanted.has(id)) continue
      api.chart.removeSeries(s)
      api.extra.delete(id)
    }
    for (const study of studies) {
      let s = api.extra.get(study.id)
      if (!s) {
        const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }
        if (study.kind === 'volume') {
          s = api.chart.addSeries(HistogramSeries, { ...quiet, priceScaleId: 'volume', priceFormat: { type: 'volume' } })
          api.chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.88, bottom: 0 }, visible: false })
        } else if (study.kind === 'rsi') {
          s = api.chart.addSeries(LineSeries, { ...quiet, lineWidth: 2, priceFormat: { type: 'custom', formatter: (v) => (v === 30 || v === 70 ? String(v) : ''), minMove: 1 }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }, 1)
          for (const level of [30, 70]) s.createPriceLine({ price: level, color: c.ruleStrong, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, axisLabelColor: c.ruleStrong, axisLabelTextColor: c.ground, title: '' })
          api.chart.panes()[1]?.setStretchFactor(0.24)
          api.chart.panes()[0].setStretchFactor(1)
        } else s = api.chart.addSeries(LineSeries, { ...quiet, lineWidth: 2 })
        api.extra.set(study.id, s)
      }
      if (study.kind === 'volume') {
        s.setData(candles.map((b) => ({ time: wall(b.time), value: b.volume, color: `${c.ruleStrong}55` })))
      } else {
        s.applyOptions({ color: c[study.color] ?? c.ink, lineStyle: study.style ?? LineStyle.Solid })
        s.setData(candles.map((b, i) => (study.values[i] == null ? { time: wall(b.time) } : { time: wall(b.time), value: study.values[i] })))
      }
    }
  }, [api, studies, candles, theme])

  // ── Zones, drawings, markers ─────────────────────────────────────────────
  useEffect(() => {
    const data = { ...zones, colors: readColors() }
    api?.zoneLayer.set(data, timeline)
    api?.labelLayer.set(data, timeline)
  }, [api, zones, timeline, theme])

  useEffect(() => {
    if (!api) return
    const c = readColors()
    api.marks.setMarkers((markers ?? []).map((m) => ({
      time: wall(m.time), position: m.position, shape: m.shape, text: m.text, size: m.size ?? 1, color: c[m.color],
    })))
  }, [api, markers, bars, theme])

  useEffect(() => {
    if (!api || !focus || !timeline.times.length) return
    const from = timeline.indexOf(focus.start)
    const to = timeline.indexOf(focus.end)
    const pad = Math.max(25, (to - from) * 0.6)
    api.chart.timeScale().setVisibleLogicalRange({ from: from - pad, to: to + pad })
  }, [api, focus, timeline])

  const [preview, setPreview] = useState(null)
  const [moving, setMoving] = useState(null) // a drawing mid-drag
  const shown = useMemo(() => (moving ? (drawings ?? []).map((d) => (d.id === moving.id ? moving : d)) : drawings ?? []), [drawings, moving])
  const [draftTool, setDraftTool] = useState(tool)
  if (draftTool !== tool) { // a different tool was picked: forget a half-made drawing
    setDraftTool(tool)
    setPreview(null)
    if (tool) setSelected(null)
  }
  useEffect(() => {
    api?.drawingLayer.set({ drawings: shown, preview, selected, colors: readColors() }, timeline)
  }, [api, shown, preview, selected, timeline, theme])

  // ── Order lines ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!api) return
    const c = readColors()
    const wanted = new Set(lines.map((l) => l.id))
    for (const [id, line] of api.priceLines) {
      if (wanted.has(id)) continue
      api.series.removePriceLine(line)
      api.priceLines.delete(id)
    }
    for (const l of lines) {
      const color = { up: c.up, down: c.down, ink: c.ink }[l.tone]
      const label = { up: c.upFill, down: c.downFill, ink: c.ink }[l.tone]
      // High-contrast mode repaints the labels, so there the chart picks text that shows up on them.
      const labelText = forced.matches ? '' : l.tone === 'ink' ? c.ground : '#ffffff'
      const options = { price: l.price, color, axisLabelColor: label, axisLabelTextColor: labelText, lineWidth: 1, lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: true, title: l.label }
      const existing = api.priceLines.get(l.id)
      if (existing) existing.applyOptions(options)
      else api.priceLines.set(l.id, api.series.createPriceLine(options))
    }
    api.edgeLayer.set({ lines, colors: c })
  }, [api, lines, theme])

  // Keep the order's lines in view, unless one is so far off that the candles would be squashed.
  // Hold still during a drag, or the scale would slide away from under the pointer.
  const dragging = dragLabel != null
  useEffect(() => {
    if (!api || dragging) return
    const prices = lines.map((l) => l.price).filter(Number.isFinite)
    api.series.applyOptions({
      autoscaleInfoProvider: (original) => {
        const info = original()
        if (!info?.priceRange) return info
        let { minValue, maxValue } = info.priceRange
        const most = (maxValue - minValue) * 2.5
        for (const p of prices) {
          const [low, high] = [Math.min(minValue, p), Math.max(maxValue, p)]
          if (high - low <= most) [minValue, maxValue] = [low, high]
        }
        return { ...info, priceRange: { minValue, maxValue } }
      },
    })
  }, [api, lines, dragging])

  // ── Pointer ──────────────────────────────────────────────────────────────
  // Listeners sit on the container in the capture phase, ahead of the chart's own panning.
  const latest = useRef({})
  useEffect(() => {
    latest.current = { lines, onLineDrag, onLineDrop, drawings, tool, magnet, onDraw, onDrawingChange, candles, timeline, preview }
  })

  useEffect(() => {
    if (!api) return
    const { node, chart, series, drawingLayer } = api
    const point = (e) => {
      const p = e.touches?.[0] ?? e.changedTouches?.[0] ?? e
      const box = node.getBoundingClientRect()
      return [p.clientX - box.left, p.clientY - box.top]
    }
    const inPlot = ([x, y]) => x < node.clientWidth - chart.priceScale('right').width() && y < chart.panes()[0].getHeight()
    const at = (x, y) => {
      const { timeline: line, magnet: snap, candles: list } = latest.current
      const time = line.timeAt(chart.timeScale().coordinateToLogical(x) ?? 0)
      let price = series.coordinateToPrice(y)
      if (snap) {
        const bar = list[Math.round(line.indexOf(time))]
        if (bar) price = [bar.open, bar.high, bar.low, bar.close].reduce((a, b) => (Math.abs(b - price) < Math.abs(a - price) ? b : a))
      }
      return { time, price: +price.toFixed(2) }
    }
    const lineAt = ([, y], reach) => {
      let best = null
      let distance = reach
      for (const l of latest.current.lines) {
        if (!l.draggable) continue
        const d = Math.abs((series.priceToCoordinate(l.price) ?? Infinity) - y)
        if (d <= distance) { best = l; distance = d }
      }
      return best
    }
    const drawingAt = (p, reach) => {
      for (const d of [...(latest.current.drawings ?? [])].reverse()) {
        const part = hitDrawing(d, p, drawingLayer.scale, reach)
        if (part) return { drawing: d, part }
      }
      return null
    }

    let cleanup = null
    const drag = (e, onMove, onEnd) => {
      e.preventDefault()
      e.stopPropagation()
      const touch = e.type === 'touchstart'
      const move = (ev) => { ev.preventDefault(); onMove(point(ev)) }
      const end = (ev) => { cleanup(); onEnd(point(ev)) }
      const [m, u] = touch ? ['touchmove', 'touchend'] : ['mousemove', 'mouseup']
      document.addEventListener(m, move, { passive: false })
      document.addEventListener(u, end)
      document.addEventListener('touchcancel', end)
      cleanup = () => {
        document.removeEventListener(m, move)
        document.removeEventListener(u, end)
        document.removeEventListener('touchcancel', end)
        cleanup = null
      }
    }

    const onDown = (e) => {
      if (e.button || e.touches?.length > 1) return
      const p = point(e)
      if (!inPlot(p)) return
      // Pressing on the chart leaves whatever field was being typed in.
      if (document.activeElement?.matches('input, select')) document.activeElement.blur()
      const { tool: active, onDraw: finish, onDrawingChange: change } = latest.current
      const reach = e.type === 'touchstart' ? 16 : GRAB

      if (active === 'hline') {
        drag(e, () => {}, (q) => finish({ type: 'hline', price: at(...q).price }))
        return
      }
      if (active) {
        // Drag it out in one go, or click once for each corner.
        const started = latest.current.preview
        const p1 = started?.p1 ?? at(...p)
        setPreview({ type: active, p1, p2: at(...p) })
        drag(e, (q) => setPreview({ type: active, p1, p2: at(...q) }), (q) => {
          if (!started && Math.hypot(q[0] - p[0], q[1] - p[1]) < 6) return
          setPreview(null)
          finish({ type: active, p1, p2: at(...q) })
        })
        return
      }

      const line = lineAt(p, reach)
      if (line) {
        let last = null
        drag(e, (q) => {
          last = series.coordinateToPrice(q[1])
          setDragLabel({ id: line.id, y: q[1] + node.offsetTop })
          latest.current.onLineDrag?.(line.id, last)
        }, () => {
          setDragLabel(null)
          if (last != null) latest.current.onLineDrop?.(line.id, last)
        })
        return
      }

      const hit = drawingAt(p, reach)
      setSelected(hit?.drawing.id ?? null)
      if (!hit) return
      let patch = null
      drag(e, (q) => {
        patch = dragDrawing(hit.drawing, hit.part, p, q, drawingLayer.scale, at)
        setMoving({ ...hit.drawing, ...patch })
      }, () => {
        setMoving(null)
        if (patch) change(hit.drawing.id, patch)
      })
    }

    const onHover = (e) => {
      const p = point(e)
      const { tool: active, preview: started } = latest.current
      if (!inPlot(p)) { setCursor(null); return }
      if (active) {
        setCursor('crosshair')
        if (started && !cleanup) setPreview({ ...started, p2: at(...p) })
        return
      }
      setCursor(lineAt(p, GRAB) ? 'ns-resize' : drawingAt(p, GRAB) ? 'pointer' : null)
    }

    node.addEventListener('mousedown', onDown, true)
    node.addEventListener('touchstart', onDown, { capture: true, passive: false })
    node.addEventListener('mousemove', onHover)
    return () => {
      cleanup?.()
      node.removeEventListener('mousedown', onDown, true)
      node.removeEventListener('touchstart', onDown, true)
      node.removeEventListener('mousemove', onHover)
    }
  }, [api])

  const selectedDrawing = !!drawings?.some((d) => d.id === selected)
  useEffect(() => {
    if (!selectedDrawing) return // it may belong to another symbol's chart
    const onKey = (e) => {
      if (e.target.closest?.('input, select, textarea')) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onDrawingRemove(selected); setSelected(null) }
      if (e.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, selectedDrawing, onDrawingRemove])

  // ── Readout ──────────────────────────────────────────────────────────────
  const hovered = useMemo(() => (hover == null ? -1 : bars.findLastIndex((b) => b.time <= hover)), [hover, bars])
  const index = hovered >= 0 ? hovered : candles.length - 1
  const bar = candles[index]
  const change = bar && index > 0 ? bar.close - candles[index - 1].close : null

  return (
    <div className="chart" data-cursor={cursor ?? undefined}>
      <div ref={mount} className="chart-canvas" role="img" aria-label={bar ? `${label}. Last price ${formatPrice(candles.at(-1).close)}` : label} />
      {bar && (
        <div className="chart-readout num" data-idle={hovered < 0 || undefined} aria-hidden="true">
          {studies.filter((s) => s.kind !== 'volume' && s.values[index] != null).map((s) => (
            <span key={s.id} className="chart-key" style={{ '--key': `var(--${{ ink2: 'ink-2' }[s.color] ?? s.color})` }}>{s.label} <b>{formatPrice(s.values[index], s.kind === 'rsi' ? 0 : 2)}</b></span>
          ))}
          <span className="chart-bar">
            <span>{formatET(bar.time, seconds < 86400 ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            <span>O {formatPrice(bar.open)}</span><span>H {formatPrice(bar.high)}</span><span>L {formatPrice(bar.low)}</span><span>C {formatPrice(bar.close)}</span>
            {change != null && <span className={change >= 0 ? 'up' : 'down'}>{signed(change)}</span>}
          </span>
        </div>
      )}
      {dragLabel && <DragLabel line={lines.find((l) => l.id === dragLabel.id)} y={dragLabel.y} />}
      {selectedDrawing && (
        <button type="button" className="btn btn-small chart-delete" onClick={() => { onDrawingRemove(selected); setSelected(null) }}>Delete drawing</button>
      )}
      {overlay}
    </div>
  )
}

function DragLabel({ line, y }) {
  return line ? <div className="chart-drag num" data-tone={line.tone} style={{ top: y }}>{line.label}, {formatPrice(line.price)}</div> : null
}
