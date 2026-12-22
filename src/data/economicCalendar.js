// The three scheduled releases that reliably move index futures. Times are ET.
// CPI and jobs dates follow the BLS schedule, including the reports that moved after the 2025 and
// 2026 funding lapses. Fed dates are the second day of each meeting, when the decision comes out.
// The Fed's October 2027 meeting is about strategy, with no decision planned, so it isn't listed.

const EVENTS = {
  jobs: {
    label: 'Jobs', name: 'Jobs report', time: '8:30 AM',
    dates: `
      2025-01-10 2025-02-07 2025-03-07 2025-04-04 2025-05-02 2025-06-06 2025-07-03 2025-08-01
      2025-09-05 2025-11-20 2025-12-16
      2026-01-09 2026-02-11 2026-03-06 2026-04-03 2026-05-08 2026-06-05 2026-07-02 2026-08-07
      2026-09-04 2026-10-02 2026-11-06 2026-12-04
      2027-01-08 2027-02-05 2027-03-05 2027-04-02 2027-05-07 2027-06-04 2027-07-02 2027-08-06
      2027-09-03 2027-10-08 2027-11-05 2027-12-03`,
  },
  cpi: {
    label: 'CPI', name: 'Consumer price index', time: '8:30 AM',
    dates: `
      2025-01-15 2025-02-12 2025-03-12 2025-04-10 2025-05-13 2025-06-11 2025-07-15 2025-08-12
      2025-09-11 2025-10-24 2025-12-18
      2026-01-13 2026-02-13 2026-03-11 2026-04-10 2026-05-12 2026-06-10 2026-07-14 2026-08-12
      2026-09-11 2026-10-14 2026-11-10 2026-12-10
      2027-01-13 2027-02-11 2027-03-10 2027-04-13 2027-05-12 2027-06-10 2027-07-14 2027-08-11
      2027-09-14 2027-10-14 2027-11-10 2027-12-10`,
  },
  fed: {
    label: 'Fed', name: 'Fed rate decision', time: '2:00 PM',
    dates: `
      2025-01-29 2025-03-19 2025-05-07 2025-06-18 2025-07-30 2025-09-17 2025-10-29 2025-12-10
      2026-01-28 2026-03-18 2026-04-29 2026-06-17 2026-07-29 2026-09-16 2026-10-28 2026-12-09
      2027-01-27 2027-03-17 2027-04-28 2027-06-09 2027-07-28 2027-09-15 2027-11-17`,
  },
}

export const EVENTS_BY_DATE = {}
for (const { dates, ...event } of Object.values(EVENTS)) {
  for (const date of dates.trim().split(/\s+/)) (EVENTS_BY_DATE[date] ??= []).push({ date, ...event })
}

const ORDERED = Object.keys(EVENTS_BY_DATE).sort()

/** The next release on or after a date, or null once the list runs out. */
export function nextEvent(date) {
  const found = ORDERED.find((d) => d >= date)
  return found ? EVENTS_BY_DATE[found][0] : null
}
