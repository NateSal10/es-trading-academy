import { shortSymbol } from '../instruments'
import { formatET } from '../time'

const HEADERS = ['Trade', 'Symbol', 'Side', 'Contracts', 'Entry time (ET)', 'Entry', 'Exit time (ET)', 'Exit', 'Stop', 'Target', 'Profit', 'R', 'Bars', 'Exit reason']

const time = (ts) => formatET(ts, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(',', '')

export function tradesToCsv(trades) {
  const rows = trades.map((t) => [
    t.number, shortSymbol(t.symbol), t.side, t.contracts, time(t.openedAt), t.entry.toFixed(2), time(t.closedAt), t.exit.toFixed(2),
    t.sl.toFixed(2), t.tp.toFixed(2), t.pnl.toFixed(2), t.r.toFixed(2), t.bars, t.reason,
  ])
  return [HEADERS, ...rows].map((row) => row.join(',')).join('\r\n')
}

export function download(content, filename) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
