import { X } from 'lucide-react'
import { CONDITIONS, makeCondition, ownExits, tidyPoints } from '../../lib/backtest/rules'
import { money } from '../../lib/format'
import { catchFocus } from '../../lib/hooks'
import { pointValue } from '../../lib/instruments'
import { Disclosure, NumberField, Segmented, Select } from '../ui/fields'

const TYPES = Object.entries(CONDITIONS).map(([value, c]) => ({ value, label: c.label }))
const pick = (...pairs) => pairs.map(([value, label]) => ({ value, label }))

function TimeField({ label, value, onChange }) {
  return <label className="field"><span className="label">{label}</span><input className="input num" type="time" value={value} onChange={(e) => onChange(e.target.value)} /></label>
}

function Fields({ c, set }) {
  switch (c.type) {
    case 'ma_cross': return (
      <>
        <Select label="Price crosses" value={c.direction} onChange={(direction) => set({ direction })} options={pick(['above', 'Above'], ['below', 'Below'])} />
        <Select label="Average" value={c.ma} onChange={(ma) => set({ ma })} options={pick(['EMA', 'EMA'], ['SMA', 'SMA'])} />
        <NumberField label="Period" value={c.period} onChange={(period) => set({ period })} min={2} max={400} digits={0} />
      </>
    )
    case 'vwap': return <Select label="Price is" value={c.operator} onChange={(operator) => set({ operator })} options={pick(['above', 'Above VWAP'], ['below', 'Below VWAP'], ['crosses_above', 'Crossing above VWAP'], ['crosses_below', 'Crossing below VWAP'])} />
    case 'rsi': return (
      <>
        <Select label="RSI is" value={c.operator} onChange={(operator) => set({ operator })} options={pick(['below', 'Below'], ['above', 'Above'])} />
        <NumberField label="Level" value={c.threshold} onChange={(threshold) => set({ threshold })} min={1} max={99} digits={0} />
        <NumberField label="Period" value={c.period} onChange={(period) => set({ period })} min={2} max={100} digits={0} />
      </>
    )
    case 'range_price': return (
      <>
        <NumberField label="Low" value={c.low} onChange={(low) => set({ low })} min={0} />
        <NumberField label="High" value={c.high} onChange={(high) => set({ high })} min={0} />
      </>
    )
    default: return (
      <>
        <TimeField label="From" value={c.start} onChange={(start) => set({ start })} />
        <TimeField label="To (ET)" value={c.end} onChange={(end) => set({ end })} />
        {c.type === 'break_retest' && <NumberField label="Reward" value={c.reward} onChange={(reward) => set({ reward })} step={0.5} min={0.5} max={20} unit="to 1" />}
      </>
    )
  }
}

const NOTES = {
  range_time: 'Uses the high and low made in this window, once it has finished.',
  break_retest: 'Waits for a close outside the range, then enters at its middle. The stop goes at the far edge, so the stop and target below don’t apply.',
}

export default function RuleBuilder({ rules, problems, onChange }) {
  const { conditions, direction } = rules
  const set = (patch) => onChange({ ...rules, ...patch })
  const edit = (id, patch) => set({ conditions: conditions.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
  const own = ownExits(rules)
  const worth = (points) => (points > 0 && rules.contracts > 0 ? money(points * pointValue(rules.symbol) * rules.contracts, { cents: false }) : ' ')

  return (
    <>
      <section className="rule-section">
        <h2>Enter when</h2>
        <ol className="rules">
          {conditions.map((c, i) => (
            <li key={c.id} className="rule">
              {i > 0 && (
                <div className="rule-join">
                  <Segmented label="Join with the rules above" value={c.join} onChange={(join) => edit(c.id, { join })} options={pick(['AND', 'and'], ['OR', 'or'])} />
                </div>
              )}
              <div className="rule-head">
                <Select label="Rule" hideLabel value={c.type} onChange={(type) => set({ conditions: conditions.map((x) => (x.id === c.id ? { ...makeCondition(type), id: c.id, join: c.join } : x)) })} options={TYPES} />
                <button type="button" className="icon-btn" aria-label={`Remove rule ${i + 1}`} disabled={conditions.length === 1} onClick={() => { set({ conditions: conditions.filter((x) => x.id !== c.id) }); catchFocus(() => document.querySelector('[data-add-rule]')) }}><X size={17} /></button>
              </div>
              <div className="rule-fields" data-type={c.type}><Fields c={c} set={(patch) => edit(c.id, patch)} /></div>
              {problems.conditions[c.id] ? <p className="error" role="alert">{problems.conditions[c.id]}</p> : NOTES[c.type] && <p className="hint">{NOTES[c.type]}</p>}
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-small" data-add-rule onClick={() => set({ conditions: [...conditions, makeCondition(conditions.some((c) => c.type === 'time_window') ? 'vwap' : 'time_window')] })}>Add a rule</button>
      </section>

      <section className="rule-section">
        <h2>Trade</h2>
        <Segmented label="Direction" value={direction} onChange={(d) => set({ direction: d })} options={pick(['LONG', 'Long'], ['SHORT', 'Short'], ['BOTH', 'Both'])} />
        {direction === 'BOTH' && <p className="hint">These rules are for longs. Shorts use the opposite, so “above” becomes “below”.</p>}
        <div className="rule-pair">
          <NumberField label="Stop loss" value={rules.stop} onChange={(stop) => set({ stop })} onCommit={(n) => set({ stop: tidyPoints(n, rules.symbol) })} step={1} min={0.25} unit="pts" hint={own ? 'Set by the rule' : worth(rules.stop)} disabled={own} />
          <NumberField label="Target" value={rules.target} onChange={(target) => set({ target })} onCommit={(n) => set({ target: tidyPoints(n, rules.symbol) })} step={1} min={0.25} unit="pts" hint={own ? 'Set by the rule' : worth(rules.target)} disabled={own} />
        </div>
        <Disclosure label="Size, fees and balance">
          <div className="rule-pair">
            <NumberField label="Contracts" value={rules.contracts} onChange={(contracts) => set({ contracts })} min={1} max={100} digits={0} />
            <NumberField label="Round-trip fee" value={rules.commission} onChange={(commission) => set({ commission })} step={0.5} min={0} unit="$" />
          </div>
          <NumberField label="Starting balance" value={rules.startingBalance} onChange={(startingBalance) => set({ startingBalance })} step={5000} min={100} unit="$" />
        </Disclosure>
      </section>
    </>
  )
}
