import { useWidth } from '../../lib/hooks'
import { money } from '../../lib/format'

/** The whole account on one scale: the level that ends it, where it stands, and where it is headed. */
export default function AccountRail({ summary }) {
  const [ref, width] = useWidth()
  const { balance, peak, limits, account } = summary
  // Once the trailing floor has risen past the target, the target no longer matters.
  const targetOn = limits.target > limits.floor
  const lowest = Math.min(limits.floor, balance)
  const highest = Math.max(targetOn ? limits.target : 0, peak)
  const pad = (highest - lowest) * 0.04
  const at = (v) => ((v - lowest + pad) / (highest - lowest + pad * 2)) * 100
  const px = (a, b) => (Math.abs(at(a) - at(b)) / 100) * width

  const gap = 125 // room a label needs
  const showTarget = targetOn && px(limits.target, limits.floor) > gap
  const showStart = account.startingBalance > limits.floor && px(account.startingBalance, limits.floor) > gap && !(showTarget && px(account.startingBalance, limits.target) < gap)
  // Centre each label on its mark, but never past the ends. Widths are close estimates.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
  const big = (width < 600 ? 18 : 22) * rem
  const now = money(balance)
  const place = (v, text, per = 7.6 * rem) => {
    const size = text.length * per
    return { left: Math.max(0, Math.min(width - size, (at(v) / 100) * width - size / 2)) }
  }
  const peakText = `Peak ${money(peak)}`
  const showPeak = peak > balance && place(peak, peakText).left > place(balance, now, big).left + now.length * big + 14
  const floorText = `Floor ${money(limits.floor)}`
  const startText = `Start ${money(account.startingBalance)}`
  const targetText = `Target ${money(limits.target)}`

  return (
    <div className="rail" ref={ref}>
      <div className="rail-labels num">
        <span className="rail-now" style={place(balance, now, big)}>{now}</span>
        {showPeak && <span style={place(peak, peakText)}>{peakText}</span>}
      </div>
      <div className="rail-track">
        <span className="rail-cushion" data-low={limits.drawdownLeft < account.rules.maxDrawdown * 0.3} style={{ left: `${at(limits.floor)}%`, width: `${Math.max(0, at(balance) - at(limits.floor))}%` }} />
        <i className="rail-tick" data-kind="floor" style={{ left: `${at(limits.floor)}%` }} />
        {account.startingBalance > limits.floor && <i className="rail-tick" style={{ left: `${at(account.startingBalance)}%` }} />}
        {showPeak && <i className="rail-tick" style={{ left: `${at(peak)}%` }} />}
        {targetOn && <i className="rail-tick" data-kind="target" style={{ left: `${at(limits.target)}%` }} />}
        <i className="rail-marker" style={{ left: `${at(balance)}%` }} />
      </div>
      <div className="rail-labels num">
        <span style={place(limits.floor, floorText)}>{floorText}</span>
        {showStart && <span style={place(account.startingBalance, startText)}>{startText}</span>}
        {showTarget && <span style={place(limits.target, targetText)}>{targetText}</span>}
      </div>
    </div>
  )
}
