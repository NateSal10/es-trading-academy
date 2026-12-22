import useDesk from '../../store/desk'
import useStore from '../../store'
import { isFresh } from '../../lib/feed/live'
import { useNow } from '../../lib/hooks'
import { money, rMultiple, signedMoney, tone } from '../../lib/format'
import { isFuture, shortSymbol } from '../../lib/instruments'
import { marketStatus } from '../../lib/market'
import { formatDateTime } from '../../lib/time'
import Ticket from './Ticket'
import Position from './Position'
import Result from './Result'

export default function SidePanel({ desk, summary }) {
  const order = useDesk((s) => s.order)
  const result = useDesk((s) => s.result)
  // The finished trade may have been graded or deleted since.
  const saved = useStore((s) => s.trades.find((t) => t.id === result?.id))
  return (
    <aside className="side-panel" aria-label="Trading">
      {order && order.symbol !== desk.symbol
        ? <ElsewhereNotice order={order} />
        : order
          ? <Position order={order} desk={desk} />
          : <Entry desk={desk} summary={summary} result={saved} />}
      {summary.limits && <Limits summary={summary} />}
      <Today summary={summary} />
    </aside>
  )
}

function ElsewhereNotice({ order }) {
  const name = shortSymbol(order.symbol)
  return (
    <div className="notice">
      <p>{order.status === 'open' ? `You’re ${order.side === 'LONG' ? 'long' : 'short'} ${order.contracts} ${name}.` : `Your ${name} order is still waiting.`} Close it before trading another symbol.</p>
      <button type="button" className="btn btn-small" onClick={() => useDesk.getState().setSymbol(order.symbol)}>Go to {name}</button>
    </div>
  )
}

function Entry({ desk, summary, result }) {
  const now = useNow(15000)
  const acknowledged = useDesk((s) => s.acknowledged[summary.account.id])
  const { account, limits, today } = summary

  if (result) return <Result trade={result} />
  if (limits && (limits.blown || limits.dailyHit) && acknowledged !== today) {
    return (
      <div className="notice" data-tone="down" role="alert">
        <h2>{limits.blown ? 'Drawdown limit reached' : 'Daily loss limit reached'}</h2>
        <p>{limits.blown
          ? `${account.name} is ${money(summary.drawdown)} below its peak. The limit is ${money(account.rules.maxDrawdown)}, so a real account would be closed.`
          : `${account.name} is down ${money(limits.dailyUsed)} today. The limit is ${money(account.rules.dailyLoss)}, so a real account would be locked until 6 PM ET.`}
        </p>
        <button type="button" className="btn btn-small" onClick={() => useDesk.getState().acknowledge(account.id, today)}>Keep practising anyway</button>
        {limits.blown && <p className="small quiet">To start over, reset the account from the account menu.</p>}
      </div>
    )
  }
  if (!desk.replay && desk.bar && !isFresh(desk.bar, now)) return <Closed desk={desk} now={now} />
  return <Ticket desk={desk} summary={summary} />
}

function Closed({ desk, now }) {
  const status = isFuture(desk.symbol) ? marketStatus(now) : null
  return (
    <div className="notice">
      <h2>{!status || status.phase === 'closed' ? 'Market closed' : 'Waiting for new prices'}</h2>
      <p>The last {shortSymbol(desk.symbol)} price is from {formatDateTime(desk.bar.time)} ET. You can’t place live orders until prices move again, but replay works any time.</p>
    </div>
  )
}

function Limits({ summary }) {
  const { limits, account, todayPnl } = summary
  const { rules } = account
  const row = (label, left, total) => (
    <div>
      <div className="limit-line"><dt>{label}</dt><dd className="num">{money(left)} left</dd></div>
      <div className="meter" data-tone={left < total * 0.3 ? 'down' : undefined}><span style={{ width: `${Math.min(100, (1 - left / total) * 100)}%` }} /></div>
    </div>
  )
  return (
    <section className="panel-section">
      <h2>{account.name}</h2>
      <dl className="limits">
        <div className="limit-line"><dt>Today</dt><dd className={`num ${tone(todayPnl)}`}>{signedMoney(todayPnl)}</dd></div>
        {row('Daily loss', limits.dailyLeft, rules.dailyLoss)}
        {row('Drawdown', limits.drawdownLeft, rules.maxDrawdown)}
      </dl>
    </section>
  )
}

function Today({ summary }) {
  const trades = [...summary.todayTrades].reverse()
  return (
    <section className="panel-section">
      <h2>Today’s trades</h2>
      {trades.length
        ? (
          <ul className="today">
            {trades.slice(0, 12).map((t) => (
              <li key={t.id}>
                <span className="side num" data-side={t.side}>{t.side === 'LONG' ? 'Long' : 'Short'} {t.contracts} {shortSymbol(t.symbol)}</span>
                <span className="num quiet">{rMultiple(t.r)}</span>
                <b className={`num ${tone(t.pnl)}`}>{signedMoney(t.pnl)}</b>
              </li>
            ))}
          </ul>
        )
        : <p className="quiet small">Nothing yet. Trades you finish today are listed here.</p>}
    </section>
  )
}
