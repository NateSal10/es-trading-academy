import { useState } from 'react'
import useDesk from '../../store/desk'
import { ORDER_TYPES, profit, rFor } from '../../lib/trading/engine'
import { roundToTick, shortSymbol, tickSize, unitName } from '../../lib/instruments'
import { price, rMultiple, signedMoney } from '../../lib/format'
import { formatDateTime } from '../../lib/time'
import { Check, NumberField } from '../ui/fields'

/** A price on a live order: type freely, and it is checked and applied when you finish. */
function OrderPrice({ label, field, order, last, hint }) {
  const [draft, setDraft] = useState(null)
  const [problem, setProblem] = useState(null)
  const step = tickSize(order.symbol)
  return (
    <div>
      <NumberField
        label={label} value={draft ?? order[field]} step={step} min={step} hint={hint} invalid={!!problem}
        onChange={(n) => { setDraft(n); setProblem(null) }}
        onCommit={(n) => {
          setDraft(null)
          if (n === order[field]) return
          setProblem(Number.isFinite(n) ? useDesk.getState().amend({ [field]: n }, last) : 'Enter a price.')
        }}
      />
      {problem && <p className="error" role="alert">{problem}</p>}
    </div>
  )
}

export default function Position({ order, desk }) {
  const { last, bar } = desk
  const { cancelOrder, closePosition, amend } = useDesk.getState()
  const long = order.side === 'LONG'
  const name = `${order.contracts} ${shortSymbol(order.symbol)}`
  const dollars = (at) => signedMoney(profit(order, at), { cents: false })

  if (order.status === 'working') {
    const stopLimit = order.type === 'stop_limit'
    return (
      <section className="card" data-side={order.side} data-testid="working-order" aria-label="Waiting order">
        <div className="card-head"><b>{long ? 'Buy' : 'Sell'} {name}</b><span className="card-price num">{price(last)}</span></div>
        <div className="card-body">
          <p>
            {ORDER_TYPES[order.type].label} order, waiting{stopLimit ? (order.triggered ? ' at your limit. The trigger has been hit.' : ' for the trigger.') : '.'}
          </p>
          {stopLimit && !order.triggered && <OrderPrice label="Trigger price" field="trigger" order={order} last={last} />}
          <OrderPrice label={order.type === 'stop' ? 'Stop price' : 'Limit price'} field="entry" order={order} last={last} />
          <div className="card-pair">
            <OrderPrice label="Stop loss" field="sl" order={order} last={last} hint={dollars(order.sl)} />
            <OrderPrice label="Target" field="tp" order={order} last={last} hint={dollars(order.tp)} />
          </div>
          <button type="button" className="btn btn-wide" onClick={cancelOrder}>Cancel order</button>
        </div>
      </section>
    )
  }

  const open = last == null ? 0 : profit(order, last)
  const d = long ? 1 : -1
  const atStake = (order.sl - order.entry) * d < 0
  const canProtect = atStake && last != null && (last - order.entry) * d > 0
  return (
    <section className="card card-open" data-side={order.side} data-testid="open-position" aria-label="Open position">
      <div className="card-head"><b>{long ? 'Long' : 'Short'} {name}</b><span className="card-price num">{price(last)}</span></div>
      <div className="card-body">
        <div className="card-result">
          <strong className="num" data-testid="open-pnl">{signedMoney(open)}</strong>
          <span className="num">{rMultiple(last == null ? 0 : rFor(order, last))}</span>
        </div>
        <Bracket order={order} last={last} />
        <p className="small card-hint num">In at {price(order.entry)}, {formatDateTime(order.filledAt)}</p>
        <div className="card-pair">
          <OrderPrice label="Stop loss" field="sl" order={order} last={last} hint={dollars(order.sl)} />
          <OrderPrice label="Target" field="tp" order={order} last={last} hint={dollars(order.tp)} />
        </div>
        <Trail order={order} />
        {canProtect && <button type="button" className="btn btn-wide" onClick={() => amend({ sl: order.entry }, last)}>Move stop to entry</button>}
        <button type="button" className="btn btn-wide card-send" disabled={last == null} onClick={() => closePosition(last, bar.time)}>
          Close {order.contracts} {unitName(order.symbol, order.contracts)} at {price(last)}
        </button>
      </div>
    </section>
  )
}

function Trail({ order }) {
  const [draft, setDraft] = useState(null)
  const { amend } = useDesk.getState()
  const step = tickSize(order.symbol)
  const distance = Math.max(step, roundToTick(Math.abs(order.entry - (order.initialSl ?? order.sl)) / 2, order.symbol))
  return (
    <>
      <Check label="Trail the stop behind price" checked={!!order.trail} onChange={(on) => amend({ trail: on ? distance : null })} />
      {order.trail && (
        <NumberField
          label="Trail distance" value={draft ?? order.trail} unit="pts" min={step} step={step >= 0.25 ? 1 : 0.1} invalid={draft != null && !(draft > 0)}
          onChange={setDraft} onCommit={(n) => { setDraft(null); if (n > 0) amend({ trail: n }) }}
        />
      )}
    </>
  )
}

/** Where price sits between the stop and the target. */
function Bracket({ order, last }) {
  const { sl, tp, entry } = order
  const place = (p) => `${Math.max(0, Math.min(100, ((p - sl) / (tp - sl)) * 100))}%`
  if (last == null) return null
  return (
    <div className="bracket" aria-hidden="true">
      <div className="bracket-track">
        <span className="bracket-fill" data-winning={(last - entry) * (order.side === 'LONG' ? 1 : -1) >= 0} style={{ left: `min(${place(entry)}, ${place(last)})`, right: `calc(100% - max(${place(entry)}, ${place(last)}))` }} />
        <span className="bracket-entry" style={{ left: place(entry) }} />
        <span className="bracket-now" style={{ left: place(last) }} />
      </div>
      <div className="bracket-ends small"><span>Stop</span><span>Target</span></div>
    </div>
  )
}
