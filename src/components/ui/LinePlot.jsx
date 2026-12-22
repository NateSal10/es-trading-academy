import { useId, useState } from 'react'
import { useWidth } from '../../lib/hooks'
import { money } from '../../lib/format'
import { ticks } from '../../lib/chart/ticks'

const compact = (v) => (Math.abs(v) >= 10000
  ? `${v < 0 ? '−' : ''}$${(Math.abs(v) / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`
  : money(v))

/**
 * A balance over time. `points` are { x, value, title }, oldest first. `lines` are fixed levels
 * such as a drawdown floor, { value, label, tone }.
 */
export default function LinePlot({ points, start, lines = [], height = 240, step = false, label, onPick }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const clip = useId()
  const left = 54
  const right = 8
  const top = 10
  const bottom = 8
  const values = points.map((p) => p.value)
  const reach = Math.max(...values) - Math.min(...values)
  // Include a fixed level only when it is close enough not to flatten the line.
  const near = lines.filter((l) => l.value >= Math.min(...values) - Math.max(reach * 2.5, start * 0.05) && l.value <= Math.max(...values) + Math.max(reach * 2.5, start * 0.05))
  const all = [...values, start, ...near.map((l) => l.value)]
  const pad = (Math.max(...all) - Math.min(...all)) * 0.06 || start * 0.01
  const min = Math.min(...all) - pad
  const max = Math.max(...all) + pad
  const x0 = points[0].x
  const x1 = points[points.length - 1].x
  const X = (x) => left + ((x - x0) / (x1 - x0 || 1)) * (width - left - right)
  const Y = (v) => top + (1 - (v - min) / (max - min)) * (height - top - bottom)

  let path = `M${X(x0).toFixed(1)} ${Y(points[0].value).toFixed(1)}`
  for (let i = 1; i < points.length; i++) {
    path += step ? `H${X(points[i].x).toFixed(1)}V${Y(points[i].value).toFixed(1)}` : `L${X(points[i].x).toFixed(1)} ${Y(points[i].value).toFixed(1)}`
  }
  const area = `${path}V${Y(start)}H${X(x0)}Z`
  const find = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    const at = x0 + ((e.clientX - box.left - left) / (width - left - right)) * (x1 - x0)
    let best = 0
    points.forEach((p, i) => { if (Math.abs(p.x - at) < Math.abs(points[best].x - at)) best = i })
    return best
  }
  const shown = hover != null ? points[hover] : null

  return (
    <div className="plot" ref={ref}>
      {width > 0 && (
        <svg
          height={height} role="img" aria-label={label} style={{ cursor: onPick ? 'pointer' : undefined, touchAction: 'pan-y' }}
          onPointerMove={(e) => setHover(find(e))} onPointerLeave={() => setHover(null)} onClick={(e) => onPick?.(points[find(e)])}
        >
          <rect width={width} height={height} fill="transparent" />
          {ticks(min, max).map((t) => (
            <g key={t}>
              <line x1={left} x2={width - right} y1={Y(t)} y2={Y(t)} stroke="var(--rule)" />
              <text x={left - 8} y={Y(t) + 4} textAnchor="end">{compact(t)}</text>
            </g>
          ))}
          <clipPath id={`${clip}a`}><rect x={0} y={0} width={width} height={Y(start)} /></clipPath>
          <clipPath id={`${clip}b`}><rect x={0} y={Y(start)} width={width} height={height} /></clipPath>
          <path d={area} fill="var(--blue)" opacity="0.12" clipPath={`url(#${clip}a)`} />
          <path d={area} fill="var(--red)" opacity="0.12" clipPath={`url(#${clip}b)`} />
          <line x1={left} x2={width - right} y1={Y(start)} y2={Y(start)} stroke="var(--rule-strong)" />
          {near.map((l) => (
            <g key={l.label}>
              <line x1={left} x2={width - right} y1={Y(l.value)} y2={Y(l.value)} stroke={`var(--${l.tone})`} strokeWidth="1.5" strokeDasharray="5 4" />
              <text x={width - right} className="plot-label" y={Y(l.value) + (near.some((o) => o !== l && o.value >= l.value && Y(l.value) - Y(o.value) < 20) ? 15 : -5)} textAnchor="end">{l.label} {money(l.value)}</text>
            </g>
          ))}
          <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
          {shown
            ? <><line x1={X(shown.x)} x2={X(shown.x)} y1={top} y2={height - bottom} stroke="var(--rule-strong)" /><circle cx={X(shown.x)} cy={Y(shown.value)} r="4.5" fill="var(--ink)" stroke="var(--surface)" strokeWidth="2" /></>
            : <circle cx={X(x1)} cy={Y(points.at(-1).value)} r="4" fill="var(--ink)" stroke="var(--surface)" strokeWidth="2" />}
        </svg>
      )}
      {shown && <Tip x={X(shown.x)} width={width}><b>{money(shown.value)}</b><br />{shown.title}</Tip>}
    </div>
  )
}

export function Tip({ x, width, children }) {
  const flip = x > width / 2
  return <div className="plot-tip num" style={{ left: x, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>{children}</div>
}
