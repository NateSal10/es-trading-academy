import useDesk, { REASONS } from '../../store/desk'
import useStore from '../../store'
import { GRADES } from '../../lib/trading/account'
import { shortSymbol } from '../../lib/instruments'
import { price, rMultiple, signedMoney } from '../../lib/format'
import { Segmented } from '../ui/fields'

export default function Result({ trade }) {
  const outcome = trade.pnl > 0 ? 'win' : trade.pnl < 0 ? 'loss' : 'even'
  const learning = useStore((s) => s.trades.length <= 5)
  return (
    <section className="result" data-outcome={outcome} tabIndex={-1} data-focus data-testid="trade-result" aria-label="Trade result">
      <h2>{REASONS[trade.reason]}</h2>
      <div className="card-result">
        <strong className="num" data-testid="result-pnl">{signedMoney(trade.pnl)}</strong>
        <span className="num">{rMultiple(trade.r)}</span>
      </div>
      <p className="num quiet">{trade.side === 'LONG' ? 'Long' : 'Short'} {trade.contracts} {shortSymbol(trade.symbol)}, in at {price(trade.entry)}, out at {price(trade.exit)}</p>
      {learning && <p className="small quiet">1R is what you had at risk when you got in.</p>}
      {trade.simulated && <p className="small quiet">This trade was on simulated prices.</p>}
      <div className="field">
        <span className="label">How well did you follow your plan?</span>
        <Segmented
          label="How well did you follow your plan?" value={trade.grade ?? null} options={GRADES.map((g) => ({ value: g, label: g }))}
          onChange={(grade) => useStore.getState().updateTrade(trade.id, { grade })}
        />
      </div>
      <button type="button" className="btn btn-primary btn-wide" onClick={useDesk.getState().dismissResult}>New order</button>
    </section>
  )
}
