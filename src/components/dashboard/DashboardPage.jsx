import { useMemo, useState } from 'react'
import '../../styles/dashboard.css'
import { EVENTS_BY_DATE } from '../../data/economicCalendar'
import { formatDateKey, formatDay, tradingDayOf } from '../../lib/time'
import { money, plural, signedMoney, tone } from '../../lib/format'
import { goTo, manageAccounts } from '../../lib/hooks'
import { useSummary } from '../accounts/useSummary'
import LinePlot from '../ui/LinePlot'
import Modal from '../ui/Modal'
import { Views } from '../ui/fields'
import Calendar from './Calendar'
import Limits from './Limits'
import Statistics from './Statistics'
import TradeList from './TradeList'

const VIEWS = [{ id: 'trades', label: 'Trades' }, { id: 'calendar', label: 'Calendar' }, { id: 'statistics', label: 'Statistics' }]
const LATEST = 8

export default function DashboardPage() {
  const summary = useSummary()
  const [view, setView] = useState('trades')
  const [day, setDay] = useState(null)
  const [all, setAll] = useState(false)
  const { account, trades, limits, balance, net, todayPnl, start, daily, equity } = summary

  const points = useMemo(() => [
    { x: 0, value: start, title: 'Start' },
    ...equity.map((p, i) => ({ x: i + 1, value: p.balance, title: `${signedMoney(p.pnl)}, ${formatDay(Date.parse(p.date) / 1000)}` })),
  ], [equity, start])
  const floor = useMemo(() => {
    if (!limits) return null
    const { maxDrawdown } = account.rules
    return [Math.max(account.startingBalance, account.peakFloor || 0, start), ...equity.map((p) => p.peak)].map((peak) => peak - maxDrawdown)
  }, [account, limits, equity, start])
  const newest = useMemo(() => [...trades].reverse(), [trades])

  return (
    <main className="page dashboard">
      <h1 className="sr-only">{account.name}</h1>
      <section className="overview" data-plain={!limits || undefined} aria-label="Balance">
        <div className="overview-main">
          <div className="overview-figure">
            <p className="figure" data-testid="balance">{money(balance)}</p>
            {trades.length > 0 && (
              <p className="num"><b className={tone(net)}>{signedMoney(net)}</b> <span className="quiet">overall</span><b className={tone(todayPnl)}>{signedMoney(todayPnl)}</b> <span className="quiet">today</span></p>
            )}
          </div>
          <Alert summary={summary} />
          {trades.length > 0
            ? (
              <LinePlot
                points={points} start={start} height={300} label={`Balance after each of ${trades.length} trades, now ${money(balance)}`}
                floor={floor} lines={limits && !limits.passed ? [{ value: limits.target, label: 'Target' }] : []}
              />
            )
            : (
              <div className="empty">
                <h2>No trades on this account yet</h2>
                <p className="quiet">Take one at live prices, or replay an earlier day and trade it as if it were happening now.</p>
                <button type="button" className="btn btn-primary" onClick={() => goTo('practice')}>Take a practice trade</button>
              </div>
            )}
        </div>
        {limits && <Limits summary={summary} />}
      </section>

      <section>
        <Views label="More about this account" value={view} views={VIEWS} onChange={setView}>
          {view === 'trades' && (trades.length
            ? (
              <>
                <TradeList trades={all ? newest : newest.slice(0, LATEST)} />
                {newest.length > LATEST && <button type="button" className="btn btn-small" onClick={() => setAll((a) => !a)}>{all ? `Show latest ${LATEST}` : `Show all ${newest.length}`}</button>}
              </>
            )
            : <p className="quiet">Trades you finish are listed here.</p>)}
          {view === 'calendar' && <Calendar key={account.id} summary={summary} onPick={setDay} />}
          {view === 'statistics' && (trades.length ? <Statistics summary={summary} onPick={setDay} /> : <p className="quiet">Your results are worked out here once you’ve finished a trade.</p>)}
        </Views>
      </section>
      {day && <DayDetail day={day} trades={newest.filter((t) => tradingDayOf(t.date) === day)} pnl={daily[day]} onClose={() => setDay(null)} />}
    </main>
  )
}

/** Says something only when there is something to act on. */
function Alert({ summary }) {
  const { limits, account, today } = summary
  if (limits?.blown) {
    return (
      <div className="notice" data-tone="down">
        <p>This account broke its {money(account.rules.maxDrawdown)} drawdown limit, which would close a real one.</p>
        <button type="button" className="btn btn-small" onClick={() => manageAccounts(account.id)}>Reset account</button>
      </div>
    )
  }
  if (limits?.dailyHit) return <p className="notice" data-tone="down">You’ve hit today’s {money(account.rules.dailyLoss)} loss limit. A new trading day starts at 6 PM ET.</p>
  const event = EVENTS_BY_DATE[today]?.[0]
  return event ? <p className="notice num">{event.name} comes out today at {event.time} ET. Index futures often jump on it.</p> : null
}

function DayDetail({ day, trades, pnl, onClose }) {
  const events = EVENTS_BY_DATE[day]
  return (
    <Modal title={formatDateKey(day, { weekday: 'long', month: 'long', day: 'numeric' })} onClose={onClose} width={620}>
      {events && <ul>{events.map((e) => <li key={e.label} className="num"><b>{e.name}</b> at {e.time} ET</li>)}</ul>}
      {trades.length > 0
        ? <><p className="num"><b className={tone(pnl)}>{signedMoney(pnl)}</b> from {plural(trades.length, 'trade')}</p><TradeList trades={trades} /></>
        : <p className="quiet">No trades this day.</p>}
    </Modal>
  )
}
