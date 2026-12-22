import { useId, useState } from 'react'
import { useWidth } from '../../lib/hooks'
import { money } from '../../lib/format'
import { ticks } from '../../lib/chart/ticks'

const compact = (v) => (Math.abs(v) >= 10000
  ? `${v < 0 ? '−' : ''}$${(Math.abs(v) / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`
  : money(v))

/**
 * A balance over time. `points` are { x, value, title }, oldest first. `lines` are fixed levels
 * such as a target, { value, label, tone }. `floor` is a level per point that ends the account if
 * the balance touches it; the space above it is hatched, the same way the account rail shows it.
 */
export default function LinePlot({ points, start, lines = [], floor = null, height = 240, step = false, label, onPick }) {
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
  const all = [...values, start, ...(floor ?? []), ...near.map((l) => l.value)]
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
  // The floor steps up the moment a new high is made.
  let floorPath = ''
  if (floor) {
    floorPath = `M${X(x0).toFixed(1)} ${Y(floor[0]).toFixed(1)}`
    for (let i = 1; i < points.length; i++) floorPath += `H${X(points[i].x).toFixed(1)}V${Y(floor[i]).toFixed(1)}`
    floorPath += `H${(X(x1) + 6).toFixed(1)}`
  }
  const room = floor && `${path}${points.slice(0, -1).map((p, i) => `V${Y(floor[i]).toFixed(1)}H${X(p.x).toFixed(1)}`).reverse().join('')}Z`
  // Written under the lowest step it spans, so it never sits on the line.
  const floorLabel = floor && Math.max(...floor.filter((_, i) => i === floor.length - 1 || X(points[i + 1].x) > width - right - 100).map(Y))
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
          {floor
            ? (
              <>
                <pattern id={`${clip}h`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" x2="0" y1="0" y2="6" stroke="var(--room)" strokeWidth="3" /></pattern>
                <clipPath id={`${clip}f`}><path d={`${floorPath}V0H${left}Z`} /></clipPath>
                <path d={room} fill={`url(#${clip}h)`} clipPath={`url(#${clip}f)`} />
                <path d={floorPath} fill="none" stroke="var(--red)" strokeWidth="2" />
                <text x={width - right} textAnchor="end" className="plot-label" y={Math.min(height - 2, floorLabel + 16)}>Floor {money(floor.at(-1))}</text>
              </>
            )
            : (
              <>
                <path d={area} fill="var(--blue)" opacity="0.12" clipPath={`url(#${clip}a)`} />
                <path d={area} fill="var(--red)" opacity="0.12" clipPath={`url(#${clip}b)`} />
              </>
            )}
          <line x1={left} x2={width - right} y1={Y(start)} y2={Y(start)} stroke="var(--rule-strong)" />
          {near.map((l) => (
            <g key={l.label}>
              <line x1={left} x2={width - right} y1={Y(l.value)} y2={Y(l.value)} stroke={`var(--${l.tone})`} strokeWidth="1.5" strokeDasharray="5 4" />
              <text x={left + 6} className="plot-label" y={Y(l.value) + (near.some((o) => o !== l && o.value >= l.value && Y(l.value) - Y(o.value) < 20) ? 15 : -5)}>{l.label} {money(l.value)}</text>
            </g>
          ))}
          <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
          {shown
            ? <><line x1={X(shown.x)} x2={X(shown.x)} y1={top} y2={height - bottom} stroke="var(--rule-strong)" /><circle cx={X(shown.x)} cy={Y(shown.value)} r="4.5" fill="var(--ink)" stroke="var(--surface)" strokeWidth="2" /></>
            : <circle cx={X(x1)} cy={Y(points.at(-1).value)} r="4" fill="var(--ink)" stroke="var(--surface)" strokeWidth="2" />}
        </svg>
      )}
      {shown && <Tip x={X(shown.x)} width={width}><b>{money(shown.value)}</b>{floor && <><br />{money(Math.max(0, shown.value - floor[hover]))} above the floor</>}<br />{shown.title}</Tip>}
    </div>
  )
}

export function Tip({ x, width, children }) {
  const flip = x > width / 2
  return <div className="plot-tip num" style={{ left: x, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>{children}</div>
}
