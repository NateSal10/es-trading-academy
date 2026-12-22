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

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
  const gap = 125 * rem // room a label needs
  const showTarget = targetOn && px(limits.target, limits.floor) > gap
  const showStart = account.startingBalance > limits.floor && px(account.startingBalance, limits.floor) > gap && !(showTarget && px(account.startingBalance, limits.target) < gap)
  // Leave the peak's label out when it would run into the balance. Widths here are close estimates.
  const now = money(balance)
  const peakText = `Peak ${money(peak)}`
  const showPeak = peak > balance && px(peak, balance) > (now.length * (width < 600 ? 9 : 11) + peakText.length * 3.8 + 14) * rem
  const pin = (v) => ({ at: (at(v) / 100) * width, width })

  return (
    <div className="rail" ref={ref}>
      <div className="rail-labels num">
        <Pinned className="rail-now" {...pin(balance)}>{now}</Pinned>
        {showPeak && <Pinned {...pin(peak)}>{peakText}</Pinned>}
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
        <Pinned {...pin(limits.floor)}>Floor {money(limits.floor)}</Pinned>
        {showStart && <Pinned {...pin(account.startingBalance)}>Start {money(account.startingBalance)}</Pinned>}
        {showTarget && <Pinned {...pin(limits.target)}>Target {money(limits.target)}</Pinned>}
      </div>
    </div>
  )
}

/** A label centred on its mark, but never past the ends of the rail. */
function Pinned({ at, width, className, children }) {
  const [ref, size] = useWidth()
  return <span ref={ref} className={className} style={{ left: Math.max(0, Math.min(width - size, at - size / 2)) }}>{children}</span>
}
