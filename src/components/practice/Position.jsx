import { useState } from 'react'
import useDesk, { samePrices } from '../../store/desk'
import { expectedFill, ORDER_TYPES, profit, rFor } from '../../lib/trading/engine'
import { roundToTick, shortSymbol, tickSize, unitName } from '../../lib/instruments'
import { price, rMultiple, signedMoney, tone } from '../../lib/format'
import { catchFocus } from '../../lib/hooks'
import { formatDateTime } from '../../lib/time'
import { Check, NumberField } from '../ui/fields'
import { Confirm } from '../ui/Modal'

/** A price on a live order: type freely, and it is checked and applied when you finish. */
function OrderPrice({ label, field, order, desk, hint }) {
  const [draft, setDraft] = useState(null)
  const [problem, setProblem] = useState(null)
  const step = tickSize(order.symbol)
  return (
    <NumberField
      label={label} asPrice value={draft ?? order[field]} step={step} min={step} hint={hint} error={problem} disabled={!!desk.blocked}
      onChange={(n) => { setDraft(n); setProblem(null) }}
      onCommit={(n) => {
        setDraft(null)
        if (n === order[field]) return
        setProblem(Number.isFinite(n) ? useDesk.getState().amend({ [field]: n }, desk) : 'Enter a price.')
      }}
    />
  )
}

/** `warning` is set when the open loss has used up one of the account's limits. */
export default function Position({ order, desk, warning }) {
  // Prices from somewhere else say nothing about this order.
  const last = samePrices(order, desk) ? desk.last : null
  const { abandon, cancelOrder, closePosition, amend } = useDesk.getState()
  const [dropping, setDropping] = useState(false)
  const long = order.side === 'LONG'
  const name = `${order.contracts} ${shortSymbol(order.symbol)}`
  const filled = { ...order, entry: expectedFill(order, last ?? order.entry) }
  const dollars = (at) => signedMoney(profit(filled, at), { cents: false })

  if (order.status === 'working') {
    const stopLimit = order.type === 'stop_limit'
    return (
      <section className="card" data-side={order.side} tabIndex={-1} data-focus data-testid="working-order" aria-label="Waiting order">
        <div>
          <h2>{long ? 'Buy' : 'Sell'} {name}</h2>
          <p className="quiet">{ORDER_TYPES[order.type].label} order, waiting{stopLimit ? (order.triggered ? ' at your limit. The trigger has been hit.' : ' for the trigger.') : '.'}</p>
        </div>
        <div className="card-rows">
          {stopLimit && !order.triggered && <OrderPrice label="Trigger price" field="trigger" order={order} desk={desk} />}
          <OrderPrice label={order.type === 'stop' ? 'Stop price' : 'Limit price'} field="entry" order={order} desk={desk} />
          <OrderPrice label="Stop loss" field="sl" order={order} desk={desk} hint={dollars(order.sl)} />
          <OrderPrice label="Target" field="tp" order={order} desk={desk} hint={dollars(order.tp)} />
          <Trail order={order} desk={desk} />
        </div>
        {desk.blocked && <p className="notice" role="alert">{desk.blocked}</p>}
        <button type="button" className="btn btn-wide" onClick={cancelOrder}>Cancel order</button>
      </section>
    )
  }

  const open = last == null ? null : profit(order, last)
  const d = long ? 1 : -1
  const atStake = (order.sl - order.entry) * d < 0
  const canProtect = atStake && last != null && (last - order.entry) * d > 0
  return (
    <section className="card" data-side={order.side} tabIndex={-1} data-focus data-testid="open-position" aria-label="Open position">
      <div>
        <h2>{long ? 'Long' : 'Short'} {name}</h2>
        <p className="quiet num" title={formatDateTime(order.filledAt + (order.mode === 'replay' ? desk.seconds : 0))}>In at {price(order.entry)}</p>
      </div>
      <p className="card-result">
        <strong className={`num ${tone(open)}`} data-testid="open-pnl">{signedMoney(open)}</strong>
        <span className="num quiet">{rMultiple(last == null ? null : rFor(order, last))}</span>
      </p>
      {warning && <p className="error" role="alert">{warning}</p>}
      <div className="card-rows">
        <OrderPrice label="Stop loss" field="sl" order={order} desk={desk} hint={dollars(order.sl)} />
        <OrderPrice label="Target" field="tp" order={order} desk={desk} hint={dollars(order.tp)} />
        <Trail order={order} desk={desk} />
      </div>
      {desk.blocked && <p className="notice" role="alert">{desk.blocked}</p>}
      <div className="card-actions">
        {last == null
          ? <button type="button" className="btn btn-wide" onClick={() => setDropping(true)}>Drop this trade</button>
          : (
            <button type="button" className="btn btn-primary btn-wide" disabled={!!desk.blocked} onClick={() => closePosition(desk)}>
              Close {order.contracts} {unitName(order.symbol, order.contracts)} at {price(last)}
            </button>
          )}
        {canProtect && !desk.blocked && <button type="button" className="btn btn-wide btn-plain" onClick={() => { amend({ sl: order.entry }, desk); catchFocus(() => document.querySelector('[data-testid=open-position]')) }}>Move stop to entry</button>}
      </div>
      {dropping && (
        <Confirm title="Drop this trade?" action="Drop trade" onConfirm={abandon} onClose={() => setDropping(false)}>
          <p>The trade is removed and no profit or loss is recorded. If you leave it, it carries on as soon as its prices are back.</p>
        </Confirm>
      )}
    </section>
  )
}

function Trail({ order, desk }) {
  const [draft, setDraft] = useState(null)
  const [problem, setProblem] = useState(null)
  const { amend } = useDesk.getState()
  const step = tickSize(order.symbol)
  const distance = Math.max(step, roundToTick(Math.abs(order.entry - (order.initialSl ?? order.sl)) / 2, order.symbol))
  return (
    <>
      <Check label="Trail the stop behind price" checked={!!order.trail} disabled={!!desk.blocked} onChange={(on) => { setProblem(null); amend({ trail: on ? distance : null }, desk) }} />
      {order.trail != null && (
        <NumberField
          label="Trail distance" value={draft ?? order.trail} unit="pts" min={step} step={step >= 0.25 ? 1 : 0.1} error={problem} disabled={!!desk.blocked}
          onChange={(n) => { setDraft(n); setProblem(null) }}
          onCommit={(n) => { setDraft(null); if (n !== order.trail) setProblem(Number.isFinite(n) ? amend({ trail: n }, desk) : 'Enter how many points to trail by.') }}
        />
      )}
    </>
  )
}
