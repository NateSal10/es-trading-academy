import { money } from '../../lib/format'

/** What the account can still lose, and what it still has to make. */
export default function Limits({ summary }) {
  const { account: { rules }, limits } = summary
  const low = (left, total) => (left < total * 0.3 ? 'down' : undefined)
  const rows = [
    { label: 'Left to lose today', value: money(limits.dailyLeft), share: limits.dailyLeft / rules.dailyLoss, tone: low(limits.dailyLeft, rules.dailyLoss), note: `of ${money(rules.dailyLoss)}` },
    { label: 'Left to lose in total', value: money(limits.drawdownLeft), share: limits.drawdownLeft / rules.maxDrawdown, tone: low(limits.drawdownLeft, rules.maxDrawdown), note: `before ${money(limits.floor)}` },
    limits.passed
      ? { label: 'Profit target', value: 'Reached', share: 1, tone: 'up' }
      : { label: 'Left to make', value: money(limits.toTarget), share: 1 - limits.toTarget / rules.profitTarget, tone: 'up', note: `to reach ${money(limits.target)}` },
  ]
  return (
    <dl className="limits">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd className="num"><b>{r.value}</b>{r.note && <span className="small quiet"> {r.note}</span>}</dd>
          <dd className="meter" data-tone={r.tone} aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(1, r.share)) * 100}%` }} /></dd>
        </div>
      ))}
    </dl>
  )
}
