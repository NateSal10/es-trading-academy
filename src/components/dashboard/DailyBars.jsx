import { useState } from 'react'
import { useWidth } from '../../lib/hooks'
import { money, signedMoney } from '../../lib/format'
import { formatDateKey } from '../../lib/time'
import { ticks } from '../../lib/chart/ticks'
import { Tip } from '../ui/LinePlot'

/** Profit and loss per trading day, with the most a single day may make under the consistency rule. */
export default function DailyBars({ days, cap, height = 190, onPick }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const left = 54
  const values = days.map((d) => d.pnl)
  const showCap = cap > 0 && cap < Math.max(...values, 0) * 3
  const max = Math.max(0, ...values, showCap ? cap : 0) * 1.1
  const min = Math.min(0, ...values) * 1.1
  const Y = (v) => 8 + (1 - (v - min) / (max - min || 1)) * (height - 30)
  const slot = Math.min(40, (width - left - 8) / days.length)
  const bar = Math.max(2, Math.min(24, slot - 2))
  const round = Math.min(4, bar / 2)
  const labelEvery = Math.ceil(54 / slot)
  return (
    <div className="plot" ref={ref}>
      {width > 0 && (
        <svg height={height} role="img" aria-label={`Profit by day for the last ${days.length} trading days`} onPointerLeave={() => setHover(null)}>
          {ticks(min, max, 3).map((t) => (
            <g key={t}>
              <line x1={left} x2={width} y1={Y(t)} y2={Y(t)} stroke={t === 0 ? 'var(--rule-strong)' : 'var(--rule)'} />
              <text x={left - 8} y={Y(t) + 4} textAnchor="end">{money(t)}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = left + 6 + i * slot
            const h = Math.abs(Y(d.pnl) - Y(0))
            const r = Math.min(round, h)
            const up = d.pnl >= 0
            const shape = up
              ? `M${x} ${Y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`
              : `M${x} ${Y(0)}v${h - r}q0 ${r} ${r} ${r}h${bar - 2 * r}q${r} 0 ${r} ${-r}v${-(h - r)}z`
            return (
              <g key={d.day} onPointerEnter={() => setHover(i)} onClick={() => onPick(d.day)} style={{ cursor: 'pointer' }}>
                <rect x={x - 1} y={0} width={slot} height={height} fill="transparent" />
                <path d={shape} fill={up ? 'var(--blue)' : 'var(--red)'} opacity={hover == null || hover === i ? 1 : 0.5} />
                {i % labelEvery === 0 && x + 44 < width && <text x={x} y={height - 4}>{formatDateKey(d.day)}</text>}
              </g>
            )
          })}
          {showCap && (
            <g>
              <line x1={left} x2={width} y1={Y(cap)} y2={Y(cap)} stroke="var(--ink-2)" strokeWidth="1.5" strokeDasharray="5 4" />
              <text x={width} className="plot-label" y={Y(cap) - 5} textAnchor="end">40% of profit {money(cap, { cents: false })}</text>
            </g>
          )}
        </svg>
      )}
      {hover != null && days[hover] && <Tip x={left + 6 + hover * slot + bar / 2} width={width}><b>{signedMoney(days[hover].pnl)}</b><br />{formatDateKey(days[hover].day, { weekday: 'long', month: 'short', day: 'numeric' })}</Tip>}
    </div>
  )
}
