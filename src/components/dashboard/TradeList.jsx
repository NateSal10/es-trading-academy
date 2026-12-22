import { useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import useStore from '../../store'
import { REASONS } from '../../store/desk'
import { toast } from '../../store/toast'
import { GRADES } from '../../lib/trading/account'
import { catchFocus } from '../../lib/hooks'
import { shortSymbol } from '../../lib/instruments'
import { price, rMultiple, signedMoney, tone } from '../../lib/format'
import { formatDateTime } from '../../lib/time'
import { Segmented } from '../ui/fields'

/** What each trade was and what it made. Press one for its prices, grade and a way to delete it. */
export default function TradeList({ trades }) {
  const list = useRef(null)
  const [open, setOpen] = useState(null)
  const remove = (trade, index) => {
    const account = useStore.getState().accounts.find((a) => a.id === trade.accountId)
    const undo = () => {
      if (!useStore.getState().restoreTrade(trade, account)) toast('That account has been reset or deleted since, so the trade can’t come back.', { tone: 'warn' })
    }
    useStore.getState().deleteTrade(trade.id)
    toast(`${signedMoney(trade.pnl)} trade deleted.`, { action: { label: 'Undo', run: undo } })
    catchFocus(() => {
      const buttons = list.current?.querySelectorAll('.trade-row') ?? []
      return buttons[Math.min(index, buttons.length - 1)] ?? document.querySelector('dialog[open] .modal-head button') ?? document.querySelector('.views [aria-selected=true]')
    })
  }
  return (
    <ul className="trade-list" ref={list}>
      {trades.map((t, i) => (
        <li key={t.id}>
          <button type="button" className="trade-row num" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
            <span className="trade-name">{t.side === 'SHORT' ? 'Short' : 'Long'} {t.contracts} {shortSymbol(t.symbol)}{(t.mode === 'replay' || t.simulated) && <small className="quiet"> {t.simulated ? 'simulated' : 'replay'}</small>}</span>
            <span className="trade-time quiet">{formatDateTime(Date.parse(t.date) / 1000)}</span>
            <span className="trade-r quiet">{rMultiple(t.r)}</span>
            <b className={tone(t.pnl)}>{signedMoney(t.pnl)}</b>
            <ChevronDown size={16} />
          </button>
          {open === t.id && (
            <div className="trade-detail">
              <p className="num">{REASONS[t.reason] ? `${REASONS[t.reason]}. ` : ''}In at {price(t.entry)}, out at {price(t.exit)}.</p>
              <div className="trade-tools">
                <span className="small quiet">Followed the plan</span>
                <Segmented label="How well did you follow your plan?" value={t.grade ?? null} options={GRADES.map((g) => ({ value: g, label: g }))} onChange={(grade) => useStore.getState().updateTrade(t.id, { grade })} />
                <button type="button" className="btn btn-small" onClick={() => remove(t, i)}>Delete trade</button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
