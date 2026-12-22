import { useState } from 'react'
import useDesk, { draftOrder } from '../../store/desk'
import { maxContracts } from '../../lib/trading/account'
import { ORDER_TYPES, validateOrder } from '../../lib/trading/engine'
import { isFuture, pointValue, shortSymbol, tickSize, unitName } from '../../lib/instruments'
import { money, price } from '../../lib/format'
import { Check, NumberField, Segmented } from '../ui/fields'

const TYPES = Object.entries(ORDER_TYPES).map(([value, t]) => ({ value, label: t.label, title: t.hint }))

/** The order ticket, printed like a pit trading card: blue stock for buys, red for sells. */
export default function Ticket({ desk, summary }) {
  const { symbol, last, bar, source, contract } = desk
  const ticket = useDesk((s) => s.ticket)
  const [rejected, setRejected] = useState(null)
  const { setSide, setType, setTicket, clearTicket, submit } = useDesk.getState()
  const futures = isFuture(symbol)
  const ready = last != null

  const choose = (side) => {
    setRejected(null)
    setSide(side, last)
    // On a phone the ticket opens below the chart, so bring it into view.
    if (window.matchMedia('(max-width: 760px)').matches) requestAnimationFrame(() => document.querySelector('.card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }

  if (!ticket.side) {
    return (
      <section className="ticket-start" aria-label="New order">
        <button type="button" className="buy" disabled={!ready} onClick={() => choose('LONG')}><b>Buy</b><span className="num">{price(last)}</span></button>
        <button type="button" className="sell" disabled={!ready} onClick={() => choose('SHORT')}><b>Sell</b><span className="num">{price(last)}</span></button>
        <p className="small quiet">Buy if you expect {shortSymbol(symbol)} to rise, sell if you expect it to fall. Nothing is sent until you confirm.</p>
      </section>
    )
  }

  const { type, contracts } = ticket
  const long = ticket.side === 'LONG'
  const tick = tickSize(symbol)
  const draft = draftOrder(ticket, symbol, last)
  const limit = futures ? maxContracts(summary.account) : undefined
  const problem = futures && contracts > limit
    ? `${summary.account.name} can hold ${limit} ${unitName(symbol, limit)} at most.`
    : draft ? validateOrder(draft, last) : 'Enter a price for the order.'
  const dollars = (points) => (Number.isFinite(points) && contracts > 0 ? points * pointValue(symbol) * contracts : null)
  const risk = dollars(ticket.stop)
  const reward = dollars(ticket.target)
  const ratio = ticket.target / ticket.stop
  const left = summary.limits && Math.min(summary.limits.dailyLeft, summary.limits.drawdownLeft)
  const heavy = !problem && left != null && risk > left

  const set = (key) => (n) => { setRejected(null); setTicket({ [key]: n }) }
  const send = () => setRejected(submit({ bar, last, source, contract }))
  const verb = long ? 'Buy' : 'Sell'

  return (
    <form className="card" data-side={ticket.side} aria-label="Order ticket" onSubmit={(e) => { e.preventDefault(); if (!problem) send() }}>
      <div className="card-head">
        <div className="card-flip" role="radiogroup" aria-label="Side">
          <button type="button" role="radio" aria-checked={long} onClick={() => choose('LONG')}>Buy</button>
          <button type="button" role="radio" aria-checked={!long} onClick={() => choose('SHORT')}>Sell</button>
        </div>
        <span className="card-price num">{price(last)}</span>
      </div>
      <div className="card-body">
        <Segmented label="Order type" value={type} options={TYPES} onChange={(t) => { setRejected(null); setType(t, last) }} />
        <p className="small card-hint">{ORDER_TYPES[type].hint}</p>
        {type === 'stop_limit' && <NumberField label="Trigger price" value={ticket.trigger} onChange={set('trigger')} step={tick} min={tick} />}
        {type !== 'market' && <NumberField label={type === 'stop' ? 'Stop price' : 'Limit price'} value={ticket.entry} onChange={set('entry')} step={tick} min={tick} />}
        <NumberField label={futures ? 'Contracts' : 'Shares'} value={contracts} onChange={set('contracts')} min={1} max={limit} digits={0} />
        <div className="card-pair">
          <NumberField label="Stop loss" value={ticket.stop} onChange={set('stop')} step={futures ? 1 : 0.1} min={tick} unit="pts" hint={draft && risk != null ? `${price(draft.sl)}, ${money(risk, { cents: false })}` : ' '} />
          <NumberField label="Target" value={ticket.target} onChange={set('target')} step={futures ? 1 : 0.1} min={tick} unit="pts" hint={draft && reward != null ? `${price(draft.tp)}, ${money(reward, { cents: false })}` : ' '} />
        </div>
        <Check label="Trail the stop behind price" checked={ticket.trailOn} onChange={(on) => { setRejected(null); setTicket({ trailOn: on }) }} />
        {ticket.trailOn && <NumberField label="Trail distance" value={ticket.trail} onChange={set('trail')} step={futures ? 1 : 0.1} min={tick} unit="pts" />}

        <p className="card-line num">Risk {money(risk, { cents: false })} to make {money(reward, { cents: false })}{Number.isFinite(ratio) && ratio > 0 ? `, ${+ratio.toFixed(1)} to 1` : ''}</p>
        {(problem || rejected) && <p className="error" role="alert">{problem ?? rejected}</p>}
        {heavy && <p className="error">This risks more than the {money(left)} you have left.</p>}
        <button className="btn btn-wide card-send" disabled={!!problem}>
          {verb} {Number.isFinite(contracts) ? contracts : ''} {shortSymbol(symbol)} {type === 'market' ? 'now' : `at ${price(ticket.entry)}`}
        </button>
        <button type="button" className="btn btn-wide" onClick={clearTicket}>Discard</button>
      </div>
    </form>
  )
}
