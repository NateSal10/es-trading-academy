import { price } from '../format'

/**
 * A drawing layer for lightweight-charts. `paint(ctx, size, scale, data)` runs whenever the chart
 * redraws. Uses media coordinates, so one unit is one CSS pixel.
 */
export class Layer {
  constructor(paint, zOrder = 'bottom') {
    this.data = null
    const renderer = {
      draw: (target) => {
        if (!this.chart || !this.data) return
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save()
          paint(context, mediaSize, this.scale, this.data)
          context.restore()
        })
      },
    }
    this.views = [{ renderer: () => renderer, zOrder: () => zOrder }]
    this.scale = {
      y: (price) => this.series?.priceToCoordinate(price) ?? null,
      x: (time) => {
        const index = this.timeline?.indexOf(time)
        if (index == null) return null
        // The library only places whole bars, and puts anything between two at the left edge.
        const scale = this.chart.timeScale()
        const whole = Math.floor(index)
        const from = scale.logicalToCoordinate(whole)
        return from == null || whole === index ? from : from + (scale.logicalToCoordinate(whole + 1) - from) * (index - whole)
      },
      half: () => this.chart.timeScale().options().barSpacing / 2,
    }
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() { this.chart = this.series = this.requestUpdate = null }

  set(data, timeline) {
    this.data = data
    if (timeline) this.timeline = timeline
    this.requestUpdate?.()
  }

  updateAllViews() {}
  paneViews() { return this.views }
}

const FONT = "500 11px 'Hanken Grotesk Variable', sans-serif"

/** Shaded areas and levels behind the candles: { bands, boxes, levels, colors }. */
export const paintZones = (...args) => zones(false, ...args)
/** Their names, which go in front so candles and lines don't run through them. */
export const paintZoneLabels = (...args) => zones(true, ...args)

function zones(naming, ctx, { width, height }, { x, y, half }, { bands = [], boxes = [], levels = [], colors }) {
  ctx.font = FONT
  ctx.textBaseline = 'top'

  // Labels take turns: one that would land on another, or under the readout along the top, is left out.
  const taken = []
  const write = (text, left, top, backed = true) => {
    const right = left + ctx.measureText(text).width
    if (top < 26 || taken.some((t) => left < t.right + 4 && right + 4 > t.left && top < t.top + 13 && top + 13 > t.top)) return
    taken.push({ left, right, top })
    if (backed) {
      ctx.globalAlpha = 0.85
      ctx.fillStyle = colors.ground
      ctx.fillRect(left - 3, top - 2, right - left + 6, 14)
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = colors.ink2
    ctx.fillText(text, left, top)
  }

  for (const b of bands) {
    // `x` is the middle of a candle. A band takes in the whole of its first one, and stops short of the next session's.
    const left = Math.max(0, x(b.start) - half())
    const right = Math.min(width, x(b.end) - half())
    if (right <= left) continue
    if (naming) { /* only the name, below */ } else if (b.strip) {
      ctx.fillStyle = colors.amber
      ctx.globalAlpha = 0.5
      ctx.fillRect(left, height - 5, right - left, 5)
    } else {
      ctx.fillStyle = colors[b.color]
      ctx.globalAlpha = colors.shade
      ctx.fillRect(left, 0, right - left, height)
    }
    ctx.globalAlpha = 1
    const row = b.strip ? height - 20 : height * 0.86 + 3 // just under the lowest candle or order line, where the scale leaves its margin
    const w = ctx.measureText(b.label).width
    if (naming && right - left > w + 10) write(b.label, left + 5, row, !!b.strip)
  }

  const boxLabels = []
  for (const b of boxes) {
    const top = y(b.top)
    const bottom = y(b.bottom)
    if (top == null || bottom == null) continue
    const left = Math.max(-2, x(b.start))
    const right = b.end == null ? width + 2 : Math.min(width + 2, x(b.end))
    if (right <= left) continue
    const color = b.side ? (b.side === 'up' ? colors.up : colors.down) : colors.amber
    const h = Math.max(1, bottom - top)
    if (!naming) {
      ctx.fillStyle = color
      ctx.globalAlpha = 0.13
      ctx.fillRect(left, top, right - left, h)
      ctx.globalAlpha = 0.9
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      if (b.outline) ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.round(right - left), Math.round(h))
      ctx.globalAlpha = 1
    } else if (b.label && (b.outline || h > 13) && right - left > ctx.measureText(b.label).width + 8) {
      boxLabels.unshift(b.outline ? [b.label, Math.max(4, left + 2), top - 14] : [b.label, Math.max(4, left + 5), top + 3])
    }
  }

  for (const l of levels) {
    const at = y(l.price)
    if (at == null) continue
    const left = Math.max(0, x(l.start))
    const right = l.end == null ? width : Math.min(width, x(l.end))
    if (right <= left) continue
    if (!naming) {
      ctx.strokeStyle = l.side ? (l.side === 'up' ? colors.up : colors.down) : colors.ink2
      ctx.lineWidth = 1
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(left, Math.round(at) + 0.5)
      ctx.lineTo(right, Math.round(at) + 0.5)
      ctx.stroke()
      ctx.setLineDash([])
    } else if (l.label && right - left > ctx.measureText(l.label).width + 8) {
      write(l.label, left + 5, at + 3)
    }
  }
  boxLabels.forEach((label) => write(...label)) // newest first
}

/** Order lines that are off the scale, named at the edge they lie beyond: { lines, colors }. */
export function paintEdges(ctx, { width, height }, { y }, { lines, colors }) {
  ctx.font = FONT
  ctx.textBaseline = 'middle'
  const stacked = { up: 0, down: 0 }
  for (const l of lines) {
    const at = y(l.price)
    if (at == null || (at >= 0 && at <= height)) continue
    const way = at < 0 ? 'up' : 'down'
    const text = `${l.label} at ${price(l.price)}, ${way === 'up' ? 'above' : 'below'}`
    const w = ctx.measureText(text).width + 12
    const top = way === 'up' ? 4 + 21 * stacked.up++ : height - 22 - 21 * stacked.down++
    ctx.fillStyle = { up: colors.upFill, down: colors.downFill, ink: colors.ink }[l.tone]
    ctx.fillRect(width - w, top, w, 18)
    ctx.fillStyle = l.tone === 'ink' ? colors.ground : '#ffffff'
    ctx.fillText(text, width - w + 6, top + 9.5)
  }
}

/** The person's own lines and boxes, on top of the candles: { drawings, preview, selected, colors }. */
export function paintDrawings(ctx, { width }, { x, y }, { drawings, preview, selected, colors }) {
  const one = (d, faded) => {
    const active = d.id != null && d.id === selected
    ctx.globalAlpha = faded ? 0.55 : 1
    ctx.strokeStyle = colors.ink
    ctx.fillStyle = colors.ink
    ctx.lineWidth = active ? 2.5 : 1.5
    const handles = []
    if (d.type === 'hline') {
      const at = y(d.price)
      if (at == null) return
      ctx.beginPath()
      ctx.moveTo(0, at)
      ctx.lineTo(width, at)
      ctx.stroke()
      handles.push([width / 2, at])
    } else {
      const [x1, y1, x2, y2] = [x(d.p1.time), y(d.p1.price), x(d.p2.time), y(d.p2.price)]
      if ([x1, y1, x2, y2].some((n) => n == null)) return
      if (d.type === 'line') {
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        handles.push([x1, y1], [x2, y2])
      } else {
        const box = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]
        const alpha = ctx.globalAlpha
        ctx.globalAlpha = alpha * 0.08
        ctx.fillRect(...box)
        ctx.globalAlpha = alpha
        ctx.strokeRect(...box)
        handles.push([x1, y1], [x2, y2], [x1, y2], [x2, y1])
      }
    }
    if (active) {
      for (const [hx, hy] of handles) {
        ctx.fillStyle = colors.ground
        ctx.strokeStyle = colors.ink
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.rect(hx - 4, hy - 4, 8, 8)
        ctx.fill()
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
  }
  drawings.forEach((d) => one(d, false))
  if (preview) one(preview, true)
}

// ── Picking up and moving drawings ───────────────────────────────────────────

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

function toSegment([px, py], [x1, y1], [x2, y2]) {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / length)) : 0
  return near([px, py], [x1 + t * dx, y1 + t * dy])
}

/** What part of a drawing is under the pointer: 'p1', 'p2', 'c12', 'c21', 'move' or null. */
export function hitDrawing(d, point, { x, y }, reach = 8) {
  if (d.type === 'hline') {
    const at = y(d.price)
    return at != null && Math.abs(point[1] - at) <= reach ? 'move' : null
  }
  const a = [x(d.p1.time), y(d.p1.price)]
  const b = [x(d.p2.time), y(d.p2.price)]
  if ([...a, ...b].some((n) => n == null)) return null
  if (near(point, a) <= reach) return 'p1'
  if (near(point, b) <= reach) return 'p2'
  if (d.type === 'line') return toSegment(point, a, b) <= reach ? 'move' : null
  const c = [a[0], b[1]]
  const e = [b[0], a[1]]
  if (near(point, c) <= reach) return 'c12'
  if (near(point, e) <= reach) return 'c21'
  // Only the border grabs a box, so you can still pan the chart from inside it.
  const edges = [[a, c], [c, b], [b, e], [e, a]]
  return edges.some(([p, q]) => toSegment(point, p, q) <= reach) ? 'move' : null
}

/** The drawing after dragging `part` from one point to another. `at` turns a pixel into { time, price }. */
export function dragDrawing(d, part, from, to, scale, at) {
  const sideways = Math.abs(to[0] - from[0]) > 3 // moved straight up or down, it keeps its times exactly
  const shifted = (p) => {
    const q = at(scale.x(p.time) + to[0] - from[0], scale.y(p.price) + to[1] - from[1])
    return sideways ? q : { ...q, time: p.time }
  }
  if (d.type === 'hline') return { price: at(to[0], scale.y(d.price) + to[1] - from[1]).price }
  if (part === 'move') return { p1: shifted(d.p1), p2: shifted(d.p2) }
  const p = at(...to)
  if (part === 'p1') return { p1: p }
  if (part === 'p2') return { p2: p }
  if (part === 'c12') return { p1: { ...d.p1, time: p.time }, p2: { ...d.p2, price: p.price } }
  return { p1: { ...d.p1, price: p.price }, p2: { ...d.p2, time: p.time } }
}
