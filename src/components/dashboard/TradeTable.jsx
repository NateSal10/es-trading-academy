import { useRef } from 'react'
import { Trash2 } from 'lucide-react'
import useStore from '../../store'
import { toast } from '../../store/toast'
import { catchFocus } from '../../lib/hooks'
import { shortSymbol } from '../../lib/instruments'
import { price, rMultiple, signedMoney, tone } from '../../lib/format'
import { formatDateTime } from '../../lib/time'

const REASON = { target: 'Target', stop: 'Stop', trail: 'Trailing stop', manual: 'By hand' }

export default function TradeTable({ trades }) {
  const table = useRef(null)
  const remove = (trade, index) => {
    const account = useStore.getState().accounts.find((a) => a.id === trade.accountId)
    const undo = () => {
      if (!useStore.getState().restoreTrade(trade, account)) toast('That account has been reset or deleted since, so the trade can’t come back.', { tone: 'warn' })
    }
    useStore.getState().deleteTrade(trade.id)
    toast(`${signedMoney(trade.pnl)} trade deleted.`, { action: { label: 'Undo', run: undo } })
    catchFocus(() => {
      const buttons = table.current?.querySelectorAll('.c-act button') ?? []
      return buttons[Math.min(index, buttons.length - 1)] ?? document.querySelector('dialog[open] .modal-head button')
    })
  }
  return (
    <div className="table-scroll" ref={table}>
      <table className="table stack">
        <thead>
          <tr><th>Closed</th><th>Trade</th><th className="right">Profit</th><th className="right">R</th><th className="right">Entry</th><th className="right">Exit</th><th>Out by</th><th>Grade</th><th><span className="sr-only">Delete</span></th></tr>
        </thead>
        <tbody>
          {trades.map((t, i) => {
            const name = `${t.side === 'SHORT' ? 'Short' : 'Long'} ${t.contracts} ${shortSymbol(t.symbol)}`
            return (
              <tr key={t.id}>
                <td className="c-time num quiet">{formatDateTime(Date.parse(t.date) / 1000)}</td>
                <td className="c-name"><span className="side num" data-side={t.side}>{name}</span>{(t.mode === 'replay' || t.simulated) && <span className="small quiet"> {t.simulated ? 'simulated' : 'replay'}</span>}</td>
                <td className={`c-main num right ${tone(t.pnl)}`}><b>{signedMoney(t.pnl)}</b></td>
                <td className="c-r num right">{rMultiple(t.r)}</td>
                <td className="num right" data-label="In">{price(t.entry)}</td>
                <td className="num right" data-label="Out">{price(t.exit)}</td>
                <td>{REASON[t.reason] ?? '–'}</td>
                <td data-label="Grade" className={t.grade ? undefined : 'c-none'}>{t.grade ?? '–'}</td>
                <td className="c-act"><button type="button" className="icon-btn" aria-label={`Delete trade: ${name}, ${signedMoney(t.pnl)}`} title="Delete trade" onClick={() => remove(t, i)}><Trash2 size={15} /></button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
