import { useMemo, useState } from 'react'
import '../../styles/dashboard.css'
import { EVENTS_BY_DATE, nextEvent } from '../../data/economicCalendar'
import { CONSISTENCY } from '../../lib/trading/account'
import { formatDateKey, formatDay, tradingDayOf } from '../../lib/time'
import { money, percent, plural, rMultiple, signedMoney, tone } from '../../lib/format'
import { goTo, manageAccounts } from '../../lib/hooks'
import { useSummary } from '../accounts/useSummary'
import LinePlot from '../ui/LinePlot'
import Modal from '../ui/Modal'
import AccountRail from './AccountRail'
import Calendar from './Calendar'
import DailyBars from './DailyBars'
import TradeTable from './TradeTable'

export default function DashboardPage() {
  const summary = useSummary()
  const [day, setDay] = useState(null)
  const [all, setAll] = useState(false)
  const { account, trades, limits, balance, net, todayPnl, start, daily, equity } = summary
  const prop = !!limits

  const points = useMemo(() => [
    { x: 0, value: start, title: 'Start' },
    ...equity.map((p, i) => ({ x: i + 1, value: p.balance, title: `${signedMoney(p.pnl)}, ${formatDay(Date.parse(p.date) / 1000)}` })),
  ], [equity, start])
  const floor = useMemo(() => {
    if (!limits) return null
    const { maxDrawdown } = account.rules
    return [Math.max(account.startingBalance, account.peakFloor || 0, start), ...equity.map((p) => p.peak)].map((peak) => peak - maxDrawdown)
  }, [account, limits, equity, start])
  const days = useMemo(() => Object.entries(daily).sort().slice(-30).map(([d, pnl]) => ({ day: d, pnl })), [daily])
  const newest = useMemo(() => [...trades].reverse(), [trades])

  return (
    <main className="page dashboard">
      <section className="overview">
        <div className="page-head">
          <div>
            <h1>{account.name}</h1>
            <p className="quiet">{prop ? 'Prop' : 'Paper'} account, started at {money(account.startingBalance)}</p>
          </div>
          <div className="overview-actions">
            <button type="button" className="btn" onClick={manageAccounts}>Manage accounts</button>
            {limits?.blown
              ? <button type="button" className="btn btn-primary" onClick={() => manageAccounts(account.id)}>Reset account</button>
              : trades.length > 0 && <button type="button" className="btn btn-primary" onClick={() => goTo('practice')}>Trade</button>}
          </div>
        </div>
        {prop ? <AccountRail summary={summary} /> : <p className="big num">{money(balance)}</p>}
        <Status summary={summary} />
      </section>

      {trades.length === 0
        ? (
          <section className="empty">
            <h2>No trades on this account yet</h2>
            <p>Take one on live prices, or replay an earlier day and trade it as if it were happening now. Your balance curve, daily results and calendar fill in from there.</p>
            <button type="button" className="btn btn-primary" onClick={() => goTo('practice')}>Take a practice trade</button>
          </section>
        )
        : (
          <div className="dash-grid">
            <div className="block curves">
              <section>
                <div className="block-head"><h2>Balance</h2><b className={`num ${tone(net)}`}>{signedMoney(net)}</b></div>
                <LinePlot
                  points={points} start={start} label={`Balance after each of ${trades.length} trades, now ${money(balance)}`}
                  floor={floor} lines={prop && !limits.passed ? [{ value: limits.target, label: 'Target', tone: 'blue' }] : []}
                />
              </section>
              <section>
                <div className="block-head"><h2>By day</h2><b className={`num ${tone(todayPnl)}`}>{signedMoney(todayPnl)} today</b></div>
                <DailyBars days={days} cap={prop && net > 0 ? net * CONSISTENCY : null} onPick={setDay} />
                {prop && <Consistency summary={summary} />}
              </section>
            </div>
            <Stats summary={summary} />
          </div>
        )}

      <Calendar key={account.id} summary={summary} onPick={setDay} />

      {trades.length > 0 && (
        <section className="trades">
          <div className="block-head"><h2>Trades</h2>{newest.length > 10 && <button type="button" className="btn btn-small" onClick={() => setAll((a) => !a)}>{all ? 'Show latest 10' : `Show all ${newest.length}`}</button>}</div>
          <TradeTable trades={all ? newest : newest.slice(0, 10)} />
        </section>
      )}
      {day && <DayDetail day={day} trades={newest.filter((t) => tradingDayOf(t.date) === day)} pnl={daily[day]} onClose={() => setDay(null)} />}
    </main>
  )
}

/** One sentence on where the account stands and the next thing to watch for. */
function Status({ summary }) {
  const { limits, account, today } = summary
  const event = nextEvent(today)
  const next = event && (event.date === today ? `Today: ${event.name} at ${event.time} ET.` : `Next release: ${event.name}, ${formatDateKey(event.date, { weekday: 'short', month: 'short', day: 'numeric' })} at ${event.time} ET.`)
  let text = null
  if (limits?.blown) text = `This account broke its ${money(account.rules.maxDrawdown)} drawdown limit, which would close a real one. Reset it to start again.`
  else if (limits?.dailyHit) text = `You’ve hit today’s ${money(account.rules.dailyLoss)} loss limit. A new trading day starts at 6 PM ET.`
  else if (limits?.passed) text = `Profit target reached. You could still lose ${money(limits.drawdownLeft)} before hitting the floor.`
  else if (limits) text = `You can lose ${money(limits.dailyLeft)} more today, or ${money(limits.drawdownLeft)} in total. ${money(limits.toTarget)} to go to the target.`
  const alert = limits?.blown || limits?.dailyHit
  return <p className="status num" data-alert={alert || undefined}>{text} {next && !alert && <span className="quiet">{next}</span>}</p>
}

/** Three figures decide whether this is working; the rest explain them. */
function Stats({ summary: s }) {
  const rows = [
    ['Average win', signedMoney(s.averageWin, { cents: false })],
    ['Average loss', signedMoney(s.averageLoss, { cents: false })],
    ['Average trade', signedMoney(s.expectancy, { cents: false })],
    ['Best day', s.bestDay > 0 ? signedMoney(s.bestDay) : '–'],
    ['Worst day', s.worstDay < 0 ? signedMoney(s.worstDay) : '–'],
    ['Highest balance', money(s.peak)],
    ['Current run', s.streak ? plural(Math.abs(s.streak), s.streak > 0 ? 'win' : 'loss', s.streak > 0 ? 'wins' : 'losses') : '–'],
    ['Activity', `${plural(s.trades.length, 'trade')}, ${plural(s.tradingDays, 'day')}`],
  ]
  return (
    <section className="record">
      <h2>Record</h2>
      <dl className="record-lead num">
        <div><dt>Won</dt><dd>{percent(s.winRate)}</dd><dd className="small quiet">{s.wins} won, {s.losses} lost{s.breakeven ? `, ${s.breakeven} even` : ''}</dd></div>
        <div><dt>Profit factor</dt><dd>{s.profitFactor === Infinity ? 'No losses' : money(s.profitFactor, { cents: true })}</dd>{s.profitFactor !== Infinity && <dd className="small quiet">won for each $1 lost</dd>}</div>
        <div><dt>Average result</dt><dd>{rMultiple(s.averageR)}</dd><dd className="small quiet">where 1R is what you risked</dd></div>
      </dl>
      <dl className="record-rows num">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  )
}

function Consistency({ summary }) {
  const { limits, bestDay, net } = summary
  if (limits.bestDayShare == null) return <p className="small quiet">Once you’re in profit, this shows whether any one day made more than 40% of it.</p>
  const over = limits.bestDayShare > CONSISTENCY * 100
  return (
    <p className="small num">
      Your best day made {percent(limits.bestDayShare)} of your profit. {over
        ? `Funded accounts allow 40%, which would take ${money(bestDay / CONSISTENCY - net, { cents: false })} more from other days.`
        : 'That’s inside the 40% funded accounts allow.'}
    </p>
  )
}

function DayDetail({ day, trades, pnl, onClose }) {
  const events = EVENTS_BY_DATE[day]
  return (
    <Modal title={formatDateKey(day, { weekday: 'long', month: 'long', day: 'numeric' })} onClose={onClose} width={820}>
      {events && <ul>{events.map((e) => <li key={e.label} className="num"><b>{e.name}</b> at {e.time} ET</li>)}</ul>}
      {trades.length > 0
        ? <><p className="num"><b className={tone(pnl)}>{signedMoney(pnl)}</b> from {plural(trades.length, 'trade')}</p><TradeTable trades={trades} /></>
        : <p className="quiet">No trades this day.</p>}
    </Modal>
  )
}
