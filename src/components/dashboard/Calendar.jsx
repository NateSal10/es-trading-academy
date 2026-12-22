import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { EVENTS_BY_DATE } from '../../data/economicCalendar'
import { addDays, formatDateKey, tradingDayOf, weekdayOf } from '../../lib/time'
import { catchFocus } from '../../lib/hooks'
import { plural, signedMoney, tone } from '../../lib/format'

const shiftMonth = (month, n) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

/** Weeks of Monday to Friday dates covering a month. Weekend trades count toward Monday. */
function weeksOf(month) {
  let monday = `${month}-01`
  const first = weekdayOf(monday)
  monday = addDays(monday, first === 0 ? 1 : first === 6 ? 2 : 1 - first)
  const weeks = []
  while (monday.slice(0, 7) <= month) {
    weeks.push([0, 1, 2, 3, 4].map((i) => addDays(monday, i)))
    monday = addDays(monday, 7)
  }
  return weeks
}

export default function Calendar({ summary, onPick }) {
  const { daily, trades, today } = summary
  const now = today.slice(0, 7)
  const [picked, setMonth] = useState(null) // null follows the current month
  const month = picked ?? now
  const counts = useMemo(() => {
    const out = {}
    for (const t of trades) { const d = tradingDayOf(t.date); out[d] = (out[d] ?? 0) + 1 }
    return out
  }, [trades])
  const total = Object.entries(daily).filter(([d]) => d.startsWith(month)).reduce((s, [, v]) => s + v, 0)

  return (
    <section className="calendar">
      <div className="block-head">
        <h2>{formatDateKey(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
        <b className={`num ${tone(total)}`}>{signedMoney(total)}</b>
        <div className="calendar-nav">
          {month !== now && <button type="button" className="btn btn-small" onClick={() => { setMonth(null); catchFocus(() => document.querySelector('.calendar-nav button')) }}>This month</button>}
          <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button>
          <button type="button" className="icon-btn" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="calendar-grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Week'].map((d) => <span key={d} className="calendar-day small quiet">{d}</span>)}
        {weeksOf(month).map((week) => {
          const traded = week.filter((d) => d in daily && d.startsWith(month)) // so the weeks add up to the month
          const sum = traded.reduce((s, d) => s + daily[d], 0)
          return [
            ...week.map((date) => {
              const pnl = daily[date]
              const events = EVENTS_BY_DATE[date]
              const outside = !date.startsWith(month)
              const name = formatDateKey(date, { weekday: 'long', month: 'long', day: 'numeric' })
              const body = (
                <>
                  <span className="cell-date num">{+date.slice(8)}</span>
                  {events?.map((e) => <span key={e.label} className="cell-event">{e.label}</span>)}
                  {pnl != null && <b className={`num ${tone(pnl)}`}>{signedMoney(pnl, { cents: false })}</b>}
                  {counts[date] && <small className="num">{plural(counts[date], 'trade')}</small>}
                </>
              )
              const props = { className: 'cell', 'data-tone': pnl == null ? undefined : tone(pnl), 'data-outside': outside, 'data-today': date === today }
              return pnl != null || events
                ? <button key={date} type="button" {...props} aria-label={[name, pnl != null && `${signedMoney(pnl)}, ${plural(counts[date] ?? 0, 'trade')}`, events?.map((e) => e.name).join(', ')].filter(Boolean).join('. ')} onClick={() => onPick(date)}>{body}</button>
                : <div key={date} {...props}>{body}</div>
            }),
            <div key={`${week[0]}w`} className="cell cell-week num">{traded.length > 0 && <b className={tone(sum)}>{signedMoney(sum, { cents: false })}</b>}</div>,
          ]
        })}
      </div>
      <p className="small quiet">Days run from 6 PM to 5 PM ET. Jobs, CPI and Fed mark releases that tend to move index futures.</p>
    </section>
  )
}

