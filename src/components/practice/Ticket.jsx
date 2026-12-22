import { useRef, useState } from 'react'
import useDesk, { draftOrder } from '../../store/desk'
import { maxSize } from '../../lib/trading/account'
import { checkOrder, expectedFill, ORDER_TYPES } from '../../lib/trading/engine'
import { isFuture, pointValue, roundToTick, shortSymbol, tickSize } from '../../lib/instruments'
import { money, price } from '../../lib/format'
import { PHONE, reveal, useShortcutsOn } from '../../lib/hooks'
import { Check, NumberField, Segmented } from '../ui/fields'

const TYPES = Object.entries(ORDER_TYPES).map(([value, t]) => ({ value, label: t.label, title: t.hint }))

/** The order ticket, printed like a pit trading card: blue stock for buys, red for sells. */
export default function Ticket({ desk, summary }) {
  const { symbol, last, blocked } = desk
  const ticket = useDesk((s) => s.ticket)
  const shortcuts = useShortcutsOn()
  const [rejected, setRejected] = useState(null)
  const opened = useRef(0)
  const { setSide, setType, setTicket, clearTicket, submit } = useDesk.getState()
  const futures = isFuture(symbol)
  const ready = last != null

  const start = (side) => {
    opened.current = Date.now()
    setRejected(null)
    setSide(side, last)
    // On a phone the ticket opens below the chart, so bring it into view.
    if (window.matchMedia(PHONE).matches) requestAnimationFrame(() => reveal(document.querySelector('.card')))
  }

  if (!ticket.side) {
    return (
      <section className="ticket-start" aria-label="New order">
        <button type="button" className="buy" data-focus data-shortcut="b" title={shortcuts ? 'Buy (B)' : undefined} disabled={!ready} onClick={() => start('LONG')}><b>Buy</b><span className="num">{price(last)}</span></button>
        <button type="button" className="sell" data-shortcut="s" title={shortcuts ? 'Sell (S)' : undefined} disabled={!ready} onClick={() => start('SHORT')}><b>Sell</b><span className="num">{price(last)}</span></button>
        <p className="small quiet">Buy if you expect {shortSymbol(symbol)} to rise, sell if you expect it to fall. Nothing is sent until you confirm.</p>
      </section>
    )
  }

  // The second half of a double-click lands on the switch that has just replaced the button.
  const flip = (side) => {
    if (Date.now() - opened.current < 350) return
    setRejected(null)
    setSide(side, last)
  }

  const { type, contracts } = ticket
  const long = ticket.side === 'LONG'
  const tick = tickSize(symbol)
  const draft = draftOrder(ticket, symbol, last)
  const limit = maxSize(summary.account, summary.balance, futures, draft ? expectedFill(draft, last) : last)
  const problem = contracts > limit
    ? { field: 'contracts', message: futures ? `${summary.account.name} can hold ${limit} at most.` : `${limit.toLocaleString('en-US')} at most, which is four times this balance.` }
    : draft ? checkOrder(draft, last) : { field: 'entry', message: 'Enter a price for the order.' }
  const says = (field) => (problem?.field === field ? problem.message : undefined)
  const dollars = (level) => (draft && Number.isFinite(level) && contracts > 0 ? Math.abs(expectedFill(draft, last) - level) * pointValue(symbol) * contracts : null)
  const risk = dollars(draft?.sl)
  const reward = dollars(draft?.tp)
  const left = summary.limits && !summary.limits.blown && !summary.limits.dailyHit ? summary.limits.dailyLeft : null
  // A limit the market already meets doesn't wait.
  const atOnce = type === 'limit' && draft && last != null && (draft.entry - last) * (long ? 1 : -1) >= 0
  const heavy = !problem && left != null && risk > left

  const set = (key) => (n) => { setRejected(null); setTicket({ [key]: n }) }
  // Tidy what was typed to a price the market can trade at.
  const snap = (key, least = 0) => (n) => { if (Number.isFinite(n) && n > 0) setTicket({ [key]: Math.max(least, roundToTick(n, symbol)) }) }
  const elsewhere = blocked ?? rejected ?? (problem && !problem.field ? problem.message : null)

  return (
    <form
      className="card" data-side={ticket.side} aria-label="Order ticket"
      onSubmit={(e) => { e.preventDefault(); if (!problem && !blocked) setRejected(submit(desk)) }}
    >
      <div className="card-head">
        <Segmented
          className="card-flip" label="Side" value={ticket.side} onChange={flip}
          options={[{ value: 'LONG', label: 'Buy', shortcut: 'b' }, { value: 'SHORT', label: 'Sell', shortcut: 's' }]}
        />
        <span className="card-price num">{price(last)}</span>
      </div>
      <div className="card-body">
        <Segmented label="Order type" value={type} options={TYPES} onChange={(t) => { setRejected(null); setType(t, last) }} />
        <p className="small quiet card-hint">{atOnce ? `The market is already at this price or better, so this fills right away at about ${price(last)}.` : ORDER_TYPES[type].hint}</p>
        {type === 'stop_limit' && <NumberField label="Trigger price" asPrice value={ticket.trigger} onChange={set('trigger')} onCommit={snap('trigger')} step={tick} min={tick} error={says('trigger')} />}
        {type !== 'market' && <NumberField label={type === 'stop' ? 'Stop price' : 'Limit price'} asPrice value={ticket.entry} onChange={set('entry')} onCommit={snap('entry')} step={tick} min={tick} error={says('entry')} />}
        <NumberField label={futures ? 'Contracts' : 'Shares'} value={contracts} onChange={set('contracts')} min={1} max={limit} digits={0} error={says('contracts')} />
        <div className="card-pair">
          <NumberField label="Stop loss" value={ticket.stop} onChange={set('stop')} onCommit={snap('stop', tick)} step={futures ? 1 : 0.1} min={tick} unit="pts" error={says('stop')} hint={risk != null ? `${price(draft.sl)}, ${money(risk, { cents: false })}` : ' '} />
          <NumberField label="Target" value={ticket.target} onChange={set('target')} onCommit={snap('target', tick)} step={futures ? 1 : 0.1} min={tick} unit="pts" error={says('target')} hint={reward != null ? `${price(draft.tp)}, ${money(reward, { cents: false })}` : ' '} />
        </div>
        <Check label="Trail the stop behind price" checked={ticket.trailOn} onChange={(on) => { setRejected(null); setTicket({ trailOn: on }) }} />
        {ticket.trailOn && <NumberField label="Trail distance" value={ticket.trail} onChange={set('trail')} onCommit={snap('trail', tick)} step={futures ? 1 : 0.1} min={tick} unit="pts" error={says('trail')} />}

        {risk > 0 && reward > 0 && <p className="card-line num">Risk {money(risk, { cents: false })} to make {money(reward, { cents: false })}, {+(reward / risk).toFixed(1)} to 1</p>}
        {elsewhere && <p className="error" role="alert">{elsewhere}</p>}
        {heavy && <p className="caution">This risks more than the {money(left)} you have left{left < summary.limits.drawdownLeft ? ' today' : ''}.</p>}
        <button className="btn btn-wide card-send" disabled={!!problem || !!blocked}>
          {long ? 'Buy' : 'Sell'} {Number.isFinite(contracts) ? contracts : ''} {shortSymbol(symbol)} {type === 'market' ? 'now' : atOnce ? `now, near ${price(last)}` : `at ${price(ticket.entry)}`}
        </button>
        <button type="button" className="btn btn-wide" onClick={clearTicket}>Discard</button>
      </div>
    </form>
  )
}
