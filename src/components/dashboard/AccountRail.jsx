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
  const showPeak = peak > balance && px(peak, balance) > 150
  const place = (v) => ({ left: `${at(v)}%`, '--shift': at(v) < 12 ? '0%' : at(v) > 88 ? '-100%' : '-50%' })

  return (
    <div className="rail" ref={ref}>
      <div className="rail-labels num">
        <span className="rail-now" style={place(balance)}>{money(balance)}</span>
        {showPeak && <span style={place(peak)}>Peak {money(peak)}</span>}
      </div>
      <div className="rail-track">
        <span className="rail-cushion" data-low={limits.drawdownLeft < account.rules.maxDrawdown * 0.3} style={{ left: `${at(limits.floor)}%`, width: `${Math.max(0, at(balance) - at(limits.floor))}%` }} />
        <i className="rail-tick" data-kind="floor" style={{ left: `${at(limits.floor)}%` }} />
        {account.startingBalance > limits.floor && <i className="rail-tick" style={{ left: `${at(account.startingBalance)}%` }} />}
        {peak > balance && <i className="rail-tick" style={{ left: `${at(peak)}%` }} />}
        {targetOn && <i className="rail-tick" data-kind="target" style={{ left: `${at(limits.target)}%` }} />}
        <i className="rail-marker" style={{ left: `${at(balance)}%` }} />
      </div>
      <div className="rail-labels num">
        <span style={place(limits.floor)}>Floor {money(limits.floor)}</span>
        {showStart && <span style={place(account.startingBalance)}>Start {money(account.startingBalance)}</span>}
        {showTarget && <span style={place(limits.target)}>Target {money(limits.target)}</span>}
      </div>
    </div>
  )
}
