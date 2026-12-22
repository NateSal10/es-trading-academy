const HALT_1PM = 13 * 60
const CLOSE_115PM = 13 * 60 + 15
const SHUT = 0

/**
 * Days CME equity-index futures stop early, by the ET minute they stop, or don't trade at all.
 * Stock hours are worked out from these too, in lib/market.js. CME confirms exact times about two weeks ahead, at
 * cmegroup.com/trading-hours, so check these against it when adding the next year.
 */
export const EXCHANGE_HOLIDAYS = {
  '2026-11-26': HALT_1PM, // Thanksgiving
  '2026-11-27': CLOSE_115PM,
  '2026-12-24': CLOSE_115PM,
  '2026-12-25': SHUT,
  '2027-01-01': SHUT,
  '2027-01-18': HALT_1PM, // Martin Luther King Jr. Day
  '2027-02-15': HALT_1PM, // Presidents' Day
  '2027-03-26': SHUT, // Good Friday
  '2027-05-31': HALT_1PM, // Memorial Day
  '2027-06-18': HALT_1PM, // Juneteenth, observed
  '2027-07-05': HALT_1PM, // Independence Day, observed
  '2027-09-06': HALT_1PM, // Labor Day
  '2027-11-25': HALT_1PM, // Thanksgiving
  '2027-11-26': CLOSE_115PM,
  '2027-12-24': SHUT, // Christmas, observed
}
