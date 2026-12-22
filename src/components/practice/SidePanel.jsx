import { useEffect, useRef } from 'react'
import useDesk from '../../store/desk'
import useStore from '../../store'
import { canTrade } from '../../lib/feed/live'
import { catchFocus, manageAccounts, PHONE, reveal, useNow } from '../../lib/hooks'
import { limitsWithOpen } from '../../lib/trading/account'
import { money, rMultiple, signedMoney, tone } from '../../lib/format'
import { isFuture, shortSymbol } from '../../lib/instruments'
import { marketStatus } from '../../lib/market'
import { formatDateTime } from '../../lib/time'
import { useOpenProfit } from './useOpenProfit'
import Ticket from './Ticket'
import Position from './Position'
import Result from './Result'

export default function SidePanel({ desk, summary, onReplay }) {
  const panel = useRef(null)
  const order = useDesk((s) => s.order)
  const result = useDesk((s) => s.result)
  const side = useDesk((s) => s.ticket.side)
  const open = useOpenProfit()
  // The finished trade may have been graded or deleted since.
  const saved = useStore((s) => s.trades.find((t) => t.id === result?.id))
  const onAccount = order?.accountId === summary.account.id ? open : null
  const limits = summary.limits && limitsWithOpen(summary, onAccount)

  // Each step of a trade replaces the last one's controls. Carry keyboard focus along.
  const step = order ? order.status : saved ? 'result' : side ? 'ticket' : 'start'
  const previous = useRef(step)
  useEffect(() => {
    if (previous.current === step) return
    previous.current = step
    // On a phone the next card can start above what is on screen.
    if (step !== 'start' && window.matchMedia(PHONE).matches) requestAnimationFrame(() => reveal(panel.current?.querySelector('.card, .result')))
    catchFocus(() => panel.current?.querySelector('.card-flip [aria-checked=true], [data-focus]'))
  }, [step])

  let warning = null
  if (onAccount < 0 && limits && !limits.blown && !limits.dailyHit) {
    if (limits.drawdownLeft === 0) warning = 'Closing here would break your drawdown limit.'
    else if (limits.dailyLeft === 0) warning = 'Closing here would hit your daily loss limit.'
  }

  return (
    <aside className="side-panel" aria-label="Trading" ref={panel}>
      {order && order.symbol !== desk.symbol
        ? <ElsewhereNotice order={order} open={open} />
        : order
          ? <Position order={order} desk={desk} warning={warning} />
          : <Entry desk={desk} summary={summary} result={saved} onReplay={onReplay} />}
      {limits && <Limits summary={summary} limits={limits} open={onAccount} />}
      <Today summary={summary} />
    </aside>
  )
}

function ElsewhereNotice({ order, open }) {
  const name = shortSymbol(order.symbol)
  return (
    <div className="notice">
      {order.status === 'open'
        ? <p>You’re {order.side === 'LONG' ? 'long' : 'short'} {order.contracts} {name}{open != null && <>, <b className={`num ${tone(open)}`}>{signedMoney(open)}</b></>}. Close it before trading another symbol.</p>
        : <p>Your {name} order is still waiting. Cancel it before trading another symbol.</p>}
      <button type="button" className="btn btn-small" onClick={() => useDesk.getState().setSymbol(order.symbol)}>Go to {name}</button>
    </div>
  )
}

function Entry({ desk, summary, result, onReplay }) {
  const now = useNow(15000)
  const acknowledged = useDesk((s) => s.acknowledged[summary.account.id])
  const { account, limits, today } = summary

  if (result) return <Result trade={result} />
  if (limits && (limits.blown || limits.dailyHit) && acknowledged !== today) {
    return (
      <div className="notice" data-tone="down" role="alert">
        <h2>{limits.blown ? 'Drawdown limit reached' : 'Daily loss limit reached'}</h2>
        <p>{limits.blown
          ? `${account.name} fell ${money(account.rules.maxDrawdown)} or more below its highest balance, so a real account would be closed.`
          : `${account.name} lost its limit of ${money(account.rules.dailyLoss)} today, so a real account would be locked until 6 PM ET.`}
        </p>
        <div className="notice-actions">
          {limits.blown && <button type="button" className="btn btn-small" onClick={() => manageAccounts(account.id)}>Reset account</button>}
          <button type="button" className="btn btn-small" onClick={() => useDesk.getState().acknowledge(account.id, today)}>Keep practising anyway</button>
        </div>
      </div>
    )
  }
  if (!desk.replay && desk.bar && !canTrade(desk.symbol, desk.bar, now)) return <Closed desk={desk} now={now} onReplay={onReplay} />
  return <Ticket desk={desk} summary={summary} />
}

function Closed({ desk, now, onReplay }) {
  const status = isFuture(desk.symbol) ? marketStatus(now) : null
  return (
    <div className="notice">
      <h2>{!status || status.phase === 'closed' ? 'Market closed' : 'Waiting for new prices'}</h2>
      <p>The last {shortSymbol(desk.symbol)} price is from {formatDateTime(desk.bar.time)} ET. You can’t place live orders until prices move again, but you can replay an earlier day any time.</p>
      <button type="button" className="btn btn-small" onClick={onReplay}>Start a replay</button>
    </div>
  )
}

function Limits({ summary, limits, open }) {
  const { account } = summary
  const { rules } = account
  const { todayPnl } = limits
  const row = (label, left, total) => (
    <div>
      <div className="limit-line"><dt>{label}</dt><dd className="num">{money(left)} left</dd></div>
      <div className="meter" data-tone={left < total * 0.3 ? 'down' : undefined}><span style={{ width: `${Math.max(0, Math.min(100, (left / total) * 100))}%` }} /></div>
    </div>
  )
  return (
    <section className="panel-section">
      <h2>{account.name}</h2>
      <dl className="limits">
        <div className="limit-line"><dt>{open == null ? 'Today' : 'Today, open trade included'}</dt><dd className={`num ${tone(todayPnl)}`}>{signedMoney(todayPnl)}</dd></div>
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
