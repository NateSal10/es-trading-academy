import { useMemo } from 'react'
import { CONSISTENCY } from '../../lib/trading/account'
import { money, percent, plural, rMultiple, signedMoney } from '../../lib/format'
import DailyBars from './DailyBars'

/** Three figures say whether this is working. The rest explain them. */
export default function Statistics({ summary: s, onPick }) {
  const days = useMemo(() => Object.entries(s.daily).sort().slice(-30).map(([day, pnl]) => ({ day, pnl })), [s.daily])
  const rows = [
    ['Average win', signedMoney(s.averageWin, { cents: false })],
    ['Average loss', signedMoney(s.averageLoss, { cents: false })],
    ['Average trade', signedMoney(s.expectancy, { cents: false })],
    ['Current run', s.streak ? plural(Math.abs(s.streak), s.streak > 0 ? 'win' : 'loss', s.streak > 0 ? 'wins' : 'losses') : '–'],
    ['Best day', s.bestDay > 0 ? signedMoney(s.bestDay) : '–'],
    ['Worst day', s.worstDay < 0 ? signedMoney(s.worstDay) : '–'],
    ['Highest balance', money(s.peak)],
    ['Activity', `${plural(s.trades.length, 'trade')}, ${plural(s.tradingDays, 'day')}`],
  ]
  return (
    <div className="record">
      <dl className="leads num">
        <div><dt>Win rate</dt><dd>{percent(s.winRate)}</dd><dd className="small quiet">{s.wins} won, {s.losses} lost{s.breakeven ? `, ${s.breakeven} even` : ''}</dd></div>
        <div><dt>Profit factor</dt><dd>{s.profitFactor === Infinity ? 'No losses' : money(s.profitFactor, { cents: true })}</dd>{s.profitFactor !== Infinity && <dd className="small quiet">won for each $1 lost</dd>}</div>
        <div><dt>Average result</dt><dd>{rMultiple(s.averageR)}</dd><dd className="small quiet">where 1R is what you risked</dd></div>
      </dl>
      <section className="by-day">
        <h2>Profit by day</h2>
        <DailyBars days={days} cap={s.limits && s.net > 0 ? s.net * CONSISTENCY : null} onPick={onPick} />
        {s.limits && <Consistency summary={s} />}
      </section>
      <dl className="rows num">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </div>
  )
}

function Consistency({ summary: { limits, bestDay, net } }) {
  if (limits.bestDayShare == null) return <p className="small quiet">Once you’re in profit, this shows whether any one day made more than 40% of it.</p>
  const over = limits.bestDayShare > CONSISTENCY * 100
  return (
    <p className="small quiet num">
      Your best day made {percent(limits.bestDayShare)} of your profit. {over
        ? `Funded accounts allow 40%, which would take ${money(bestDay / CONSISTENCY - net, { cents: false })} more from other days.`
        : 'That’s inside the 40% funded accounts allow.'}
    </p>
  )
}
