// Converts between real timestamps and positions on the chart. The chart library places bars by
// index and only knows the timestamps it was given, so a drawing made on 5-minute candles would
// vanish on the hourly chart. Positions between bars are interpolated and those past either end are
// extended by the bar size, so a drawing always has somewhere to go.

export class Timeline {
  constructor(times, seconds) {
    this.times = times
    this.seconds = seconds
  }

  /** Index of the bar at `time`, fractional when it falls between bars. */
  indexOf(time) {
    const { times, seconds } = this
    if (!times.length) return null
    const last = times.length - 1
    if (time <= times[0]) return (time - times[0]) / seconds
    if (time >= times[last]) return last + (time - times[last]) / seconds
    let lo = 0
    let hi = last
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (times[mid] <= time) lo = mid
      else hi = mid
    }
    if (times[hi] === time) return hi
    // Inside a bar, move with the clock; across a gap such as a weekend, stay on the bar before it.
    return lo + Math.min(0.99, (time - times[lo]) / Math.min(seconds, times[hi] - times[lo]))
  }

  /** Timestamp of the bar at an index, extended beyond the data at either end. */
  timeAt(index) {
    const { times, seconds } = this
    if (!times.length) return null
    const i = Math.round(index)
    const last = times.length - 1
    if (i < 0) return times[0] + i * seconds
    if (i > last) return times[last] + (i - last) * seconds
    return times[i]
  }
}
