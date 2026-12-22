import useStore from '../../store'
import { SESSIONS } from '../../lib/market'
import Popover from '../ui/Popover'
import { Check, Disclosure } from '../ui/fields'

const INDICATORS = [['volume', 'Volume'], ['vwap', <abbr key="v" title="Volume-weighted average price for the session">VWAP</abbr>], ['ema9', 'EMA 9'], ['ema21', 'EMA 21'], ['ema50', 'EMA 50'], ['rsi', 'RSI 14']]
const AREAS = [
  ['fvg', 'Fair value gaps', 'Three-candle jumps that price hasn’t come back to.'],
  ['ob', 'Order blocks', 'The last opposite candle before a strong move.'],
  ['liq', 'Untouched highs and lows', 'Swing points where stops tend to sit.'],
]

const some = (group) => Object.values(group).some(Boolean)

/** Lines most people know first, then the more particular tools, folded away unless one is on. */
export default function Indicators({ seconds, futures, button }) {
  const { indicators, layers, sessions, openingBox } = useStore()
  const { toggleIndicator, toggleLayer, toggleSession, toggleOpeningBox } = useStore.getState()
  const noSessions = seconds > 3600
  return (
    <Popover label="Indicators" button={button} className="btn btn-small btn-plain" align="end" panelClass="indicators-panel">
      <fieldset className="pair">
        <legend className="sr-only">Indicators</legend>
        {INDICATORS.map(([id, label]) => <Check key={id} label={label} checked={indicators[id]} onChange={() => toggleIndicator(id)} />)}
      </fieldset>
      <Disclosure label="Price areas" start={some(layers) || openingBox}>
        {AREAS.map(([id, label, hint]) => <Check key={id} label={label} hint={hint} checked={layers[id]} onChange={() => toggleLayer(id)} />)}
        <Check label="8:00 to 8:15 AM range" checked={openingBox} disabled={seconds > 900} onChange={toggleOpeningBox} />
        {seconds > 900 && <p className="hint">The 8:00 range needs 15-minute candles or smaller.</p>}
      </Disclosure>
      <Disclosure label="Sessions, Eastern time" start={sessions.asiaHL || sessions.londonHL || sessions.nyHL || sessions.killZones}>
        {Object.entries(SESSIONS).map(([id, s]) => (
          <div key={id} className="session">
            <Check label={<span className="chart-key" style={{ '--key': `var(--${s.color})` }}>{s.label} <small className="quiet">{s.hours}</small></span>} checked={sessions[id]} disabled={noSessions || !futures} onChange={() => toggleSession(id)} />
            <Check label={<span>High and low<span className="sr-only"> of {s.label}</span></span>} checked={sessions[`${id}HL`]} disabled={noSessions} onChange={() => toggleSession(`${id}HL`)} />
          </div>
        ))}
        <Check label="Kill zones" hint="The busy hours around the London and New York opens, marked along the bottom." checked={sessions.killZones} disabled={noSessions} onChange={() => toggleSession('killZones')} />
        {noSessions ? <p className="hint">Sessions need 1-hour candles or smaller.</p>
          : !futures && <p className="hint">Stocks only trade in the New York session, so there’s nothing to shade.</p>}
      </Disclosure>
    </Popover>
  )
}
