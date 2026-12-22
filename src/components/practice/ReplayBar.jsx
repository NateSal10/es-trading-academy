import { useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Pause, Play, SkipBack } from 'lucide-react'
import useDesk from '../../store/desk'
import { SESSIONS } from '../../lib/market'
import { etParts, formatDateKey, tradingDay } from '../../lib/time'
import { clockLabel } from './barLabel'
import { catchFocus, PHONE, useMedia } from '../../lib/hooks'
import { Confirm } from '../ui/Modal'
import Popover from '../ui/Popover'
import { Select } from '../ui/fields'

const SPEEDS = [0.5, 1, 2, 4, 8].map((s) => ({ value: s, label: `${s}×` }))

export default function ReplayBar({ replay, seconds }) {
  const { candles, index, playing, speed, waiting } = replay
  const hasOrder = useDesk((s) => !!s.order)
  const [leaving, setLeaving] = useState(false)
  const { stepReplay, seekReplay, setReplay, exitReplay } = useDesk.getState()

  // First candle of each trading day, and of each session.
  const { days, opens } = useMemo(() => {
    const dayStarts = []
    const sessionStarts = []
    let previous = null
    const inside = {}
    candles.forEach((c, i) => {
      const day = tradingDay(c.time)
      if (day !== previous) { dayStarts.push({ day, index: i + 1 }); previous = day }
      if (seconds > 3600) return
      const { minutes } = etParts(c.time)
      for (const [id, s] of Object.entries(SESSIONS)) {
        const within = s.start < s.end ? minutes >= s.start && minutes < s.end : minutes >= s.start || minutes < s.end
        // Stop just before the open, unless a break comes first and its opening candle has to be shown.
        const follows = i > 0 && candles[i - 1].time + seconds === c.time
        if (within && !inside[id]) sessionStarts.push({ id, index: follows ? i : i + 1 })
        inside[id] = within
      }
    })
    return { days: dayStarts, opens: sessionStarts }
  }, [candles, seconds])

  const day = days.findLastIndex((d) => d.index <= index)
  const atEnd = index >= candles.length
  const nextOpen = (id) => opens.find((o) => o.id === id && o.index > index)
  const phone = useMedia(PHONE)
  const exit = () => {
    exitReplay()
    catchFocus(() => document.querySelector('[data-start-replay]'))
  }
  const leave = () => (hasOrder ? setLeaving(true) : exit())

  const jumps = (
    <>
      {seconds < 86400 && (
        <div className="replay-jumps">
          <button type="button" className="icon-btn" aria-label="Previous day" title="Previous day" disabled={waiting || day < 1} onClick={() => seekReplay(days[index > days[day].index ? day : day - 1].index)}><ChevronLeft size={16} /></button>
          <Select
            label="Trading day" hideLabel value={waiting ? '' : days[day]?.day ?? ''} disabled={waiting}
            onChange={(v) => seekReplay(days.find((d) => d.day === v).index)}
            options={days.map((d) => ({ value: d.day, label: formatDateKey(d.day, { weekday: 'short', month: 'short', day: 'numeric' }) }))}
          />
          <button type="button" className="icon-btn" aria-label="Next day" title="Next day" disabled={waiting || day >= days.length - 1} onClick={() => seekReplay(days[day + 1].index)}><ChevronRight size={16} /></button>
        </div>
      )}
      {seconds <= 3600 && (
        <div className="replay-sessions" role="group" aria-label="Next open">
          <span className="small">Next open</span>
          {Object.entries(SESSIONS).map(([id, s]) => (
            <button key={id} type="button" className="btn btn-small" title={`Go to the next ${s.label} open`} disabled={waiting || !nextOpen(id)} onClick={() => seekReplay(nextOpen(id).index)}>{s.label}</button>
          ))}
        </div>
      )}
    </>
  )

  return (
    <div className="replay" role="group" aria-label="Replay">
      <div className="replay-buttons">
        <button type="button" className="icon-btn wide-only" aria-label="Back to the start" title="Back to the start" disabled={waiting} onClick={() => seekReplay(1)}><SkipBack size={17} /></button>
        <button type="button" className="icon-btn wide-only" aria-label="Back 5 candles" title="Back 5 candles (Shift ←)" disabled={waiting} onClick={() => stepReplay(-5)}><ChevronsLeft size={18} /></button>
        <button type="button" className="icon-btn" aria-label="Back 1 candle" title="Back 1 candle (←)" disabled={waiting} onClick={() => stepReplay(-1)}><ChevronLeft size={18} /></button>
        <button type="button" className="replay-play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'} disabled={waiting || atEnd} onClick={() => setReplay({ playing: !playing })}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button type="button" className="icon-btn" aria-label="Forward 1 candle" title="Forward 1 candle (→)" disabled={waiting || atEnd} onClick={() => stepReplay(1)}><ChevronRight size={18} /></button>
        <button type="button" className="icon-btn wide-only" aria-label="Forward 5 candles" title="Forward 5 candles (Shift →)" disabled={waiting || atEnd} onClick={() => stepReplay(5)}><ChevronsRight size={18} /></button>
      </div>
      <div className="replay-speed"><Select label="Speed" hideLabel value={speed} onChange={(v) => setReplay({ speed: Number(v) })} options={SPEEDS} /></div>
      <input
        className="replay-scrub" type="range" min={1} max={Math.max(1, candles.length)} value={index} disabled={waiting}
        aria-label="Position in replay" aria-valuetext={waiting ? undefined : clockLabel(candles[index - 1], seconds)}
        style={{ '--done': `${(index / Math.max(1, candles.length)) * 100}%` }}
        onChange={(e) => seekReplay(Number(e.target.value))}
      />
      <output className="replay-time num" aria-live={playing ? 'off' : undefined}>{waiting ? 'Loading…' : atEnd ? 'End of data' : clockLabel(candles[index - 1], seconds)}</output>
      {seconds < 86400 && (phone ? <Popover label="Jump to" button={<>Jump to<ChevronDown size={14} /></>} align="end" panelClass="jump-panel">{jumps}</Popover> : <div className="replay-nav">{jumps}</div>)}
      <button type="button" className="btn btn-small replay-exit" aria-label="Leave replay" onClick={leave}>{phone ? 'Leave' : 'Leave replay'}</button>
      {leaving && (
        <Confirm title="Leave replay?" action="Leave without saving" onConfirm={exit} onClose={() => setLeaving(false)}>
          <p>Your replay order is still on. If you leave now it’s dropped and nothing is recorded. To keep the result, close the position first.</p>
        </Confirm>
      )}
    </div>
  )
}
