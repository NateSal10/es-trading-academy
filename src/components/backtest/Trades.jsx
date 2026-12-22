import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { download, tradesToCsv } from '../../lib/backtest/csv'
import { shortSymbol } from '../../lib/instruments'
import { duration, price, rMultiple, signedMoney, tone } from '../../lib/format'
import { formatDateTime } from '../../lib/time'
import { Segmented, Select } from '../ui/fields'

const REASON = { target: 'Target', stop: 'Stop', end: 'End of data' }
const COLUMNS = [
  { key: 'number', label: 'No.' },
  { key: 'openedAt', label: 'Entered' },
  { key: 'side', label: 'Side' },
  { key: 'pnl', label: 'Profit', right: true },
  { key: 'r', label: 'R', right: true },
  { key: 'entry', label: 'Entry', right: true },
  { key: 'exit', label: 'Exit', right: true },
  { key: 'reason', label: 'Out by' },
  { key: 'bars', label: 'Held', right: true },
]
const PAGE = 50

export default function Trades({ result, seconds, selected, onSelect }) {
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState({ key: 'number', dir: 1 })
  const [limit, setLimit] = useState(PAGE)
  const rows = useMemo(() => {
    const list = result.trades.filter((t) => filter === 'all' || (filter === 'won' ? t.pnl > 0 : t.pnl < 0))
    return list.sort((a, b) => (a[sort.key] < b[sort.key] ? -1 : a[sort.key] > b[sort.key] ? 1 : a.number - b.number) * sort.dir)
  }, [result, filter, sort])
  const by = (key) => { setSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: 1 })); setLimit(PAGE) }
  const { symbol, timeframe } = result.rules

  return (
    <section className="block">
      <div className="block-head">
        <h2>Trades</h2>
        <Segmented label="Show" value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE) }} options={[{ value: 'all', label: 'All' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }]} />
        <button type="button" className="btn btn-small" onClick={() => download(tradesToCsv(result.trades), `backtest-${shortSymbol(symbol).toLowerCase()}-${timeframe}.csv`)}>Download CSV</button>
      </div>
      <div className="table-scroll">
        <div className="sort-by">
          <Select label="Sort by" value={sort.key} onChange={(key) => { setSort({ key, dir: 1 }); setLimit(PAGE) }} options={COLUMNS.map((c) => ({ value: c.key, label: c.key === 'number' ? 'Order taken' : c.label }))} />
          <button type="button" className="btn btn-small" onClick={() => by(sort.key)}>{sort.dir > 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />}{sort.dir > 0 ? 'Lowest first' : 'Highest first'}</button>
        </div>
        <table className="table stack backtest-trades">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className={c.right ? 'right' : undefined} aria-sort={sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                  <button type="button" onClick={() => by(c.key)}>{c.label}{sort.key === c.key && (sort.dir > 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((t) => (
              <tr key={t.id} aria-selected={t.number === selected} onClick={() => onSelect(t)}>
                <td className="c-act num"><button type="button" className="link" aria-label={`Show trade ${t.number} on the chart`}>{t.number}</button></td>
                <td className="c-time num quiet">{formatDateTime(t.openedAt)}</td>
                <td className="c-name"><span className="side" data-side={t.side}>{t.side === 'LONG' ? 'Long' : 'Short'}</span></td>
                <td className={`c-main num right ${tone(t.pnl)}`}><b>{signedMoney(t.pnl)}</b></td>
                <td className="c-r num right">{rMultiple(t.r)}</td>
                <td className="num right" data-label="In">{price(t.entry)}</td>
                <td className="num right" data-label="Out">{price(t.exit)}</td>
                <td>{REASON[t.reason]}</td>
                <td className="num right">{duration((t.bars * seconds) / 60)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="quiet">No trades here.</p>}
      {rows.length > limit && <div><button type="button" className="btn btn-small" onClick={() => setLimit((l) => l + 200)}>Show more of {rows.length}</button></div>}
    </section>
  )
}
