import { Trash2 } from 'lucide-react'
import useStore from '../../store'
import { toast } from '../../store/toast'
import { shortSymbol } from '../../lib/instruments'
import { price, rMultiple, signedMoney, tone } from '../../lib/format'
import { formatDateTime } from '../../lib/time'

const REASON = { target: 'Target', stop: 'Stop', trail: 'Trailing stop', manual: 'By hand' }

export default function TradeTable({ trades }) {
  const remove = (trade) => {
    useStore.getState().deleteTrade(trade.id)
    toast('Trade deleted.', { action: { label: 'Undo', run: () => useStore.getState().addTrade(trade) } })
  }
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr><th>Closed</th><th>Trade</th><th className="right">Profit</th><th className="right">R</th><th className="right">Entry</th><th className="right">Exit</th><th>Out by</th><th>Grade</th><th><span className="sr-only">Delete</span></th></tr>
        </thead>
        <tbody>
          {trades.map((t) => (
            <tr key={t.id}>
              <td className="num quiet">{formatDateTime(Date.parse(t.date) / 1000)}</td>
              <td><span className="side num" data-side={t.side}>{t.side === 'SHORT' ? 'Short' : 'Long'} {t.contracts} {shortSymbol(t.symbol)}</span></td>
              <td className={`num right ${tone(t.pnl)}`}><b>{signedMoney(t.pnl)}</b></td>
              <td className="num right">{rMultiple(t.r)}</td>
              <td className="num right">{price(t.entry)}</td>
              <td className="num right">{price(t.exit)}</td>
              <td>{REASON[t.reason] ?? '–'}</td>
              <td>{t.grade ?? '–'}</td>
              <td><button type="button" className="icon-btn" aria-label="Delete trade" title="Delete trade" onClick={() => remove(t)}><Trash2 size={15} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
