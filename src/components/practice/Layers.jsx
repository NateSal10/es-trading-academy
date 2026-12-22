import { ChevronDown } from 'lucide-react'
import useStore from '../../store'
import { SESSIONS } from '../../lib/market'
import Popover from '../ui/Popover'
import { Check } from '../ui/fields'

const INDICATORS = [['volume', 'Volume'], ['vwap', 'VWAP'], ['ema9', 'EMA 9'], ['ema21', 'EMA 21'], ['ema50', 'EMA 50'], ['rsi', 'RSI 14']]
const AREAS = [['fvg', 'Fair value gaps'], ['ob', 'Order blocks'], ['liq', 'Untouched highs and lows']]

export default function Layers({ seconds }) {
  const { indicators, layers, sessions, openingBox } = useStore()
  const { toggleIndicator, toggleLayer, toggleSession, toggleOpeningBox } = useStore.getState()
  const noSessions = seconds > 3600
  const count = [...Object.values(indicators), ...Object.values(layers), ...Object.values(sessions), openingBox].filter(Boolean).length
  return (
    <Popover label="Layers" button={<>Layers <span className="num quiet">{count}</span><ChevronDown size={14} /></>} panelClass="layers-panel">
      <fieldset>
        <legend>Indicators</legend>
        {INDICATORS.map(([id, label]) => <Check key={id} label={label} checked={indicators[id]} onChange={() => toggleIndicator(id)} />)}
      </fieldset>
      <fieldset>
        <legend>Price areas</legend>
        {AREAS.map(([id, label]) => <Check key={id} label={label} checked={layers[id]} onChange={() => toggleLayer(id)} />)}
        <Check label="8:00 to 8:15 AM range" checked={openingBox} disabled={seconds > 900} onChange={toggleOpeningBox} />
        {seconds > 900 && <p className="hint">The 8:00 range needs 15-minute candles or smaller.</p>}
      </fieldset>
      <fieldset className="session-grid">
        <legend>Sessions, Eastern time</legend>
        {Object.entries(SESSIONS).map(([id, s]) => (
          <div key={id}>
            <Check label={<span>{s.label} <small className="quiet">{s.hours}</small></span>} checked={sessions[id]} disabled={noSessions} onChange={() => toggleSession(id)} />
            <Check label={<span>High and low<span className="sr-only"> of {s.label}</span></span>} checked={sessions[`${id}HL`]} disabled={noSessions} onChange={() => toggleSession(`${id}HL`)} />
          </div>
        ))}
        <Check label="Kill zones" checked={sessions.killZones} disabled={noSessions} onChange={() => toggleSession('killZones')} />
        {noSessions && <p className="hint">Sessions need 1-hour candles or smaller.</p>}
      </fieldset>
    </Popover>
  )
}
