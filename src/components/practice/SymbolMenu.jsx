import { useEffect, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import useStore from '../../store'
import useDesk from '../../store/desk'
import { useQuotes } from '../../lib/feed/useQuotes'
import { parseSymbol, shortSymbol, symbolName } from '../../lib/instruments'
import { price, signed, tone } from '../../lib/format'
import { catchFocus } from '../../lib/hooks'
import Popover from '../ui/Popover'

const SUGGESTED = ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META']

// A ticker someone typed. It joins the list once it turns out to have prices.
let typed = null

export default function SymbolMenu({ symbol, last }) {
  const priced = last != null
  useEffect(() => {
    if (!priced || typed !== symbol) return
    typed = null
    useStore.getState().addToWatchlist(symbol)
  }, [symbol, priced])
  return (
    <Popover
      label="Change symbol" className="symbol-button" panelClass="symbol-panel"
      button={<><b>{shortSymbol(symbol)}</b><span className="num">{price(last)}</span><ChevronDown size={16} /></>}
    >
      {(close) => <Panel symbol={symbol} close={close} />}
    </Popover>
  )
}

function Panel({ symbol, close }) {
  const watchlist = useStore((s) => s.watchlist)
  const quotes = useQuotes(watchlist)
  const [query, setQuery] = useState('')
  const [bad, setBad] = useState(false)
  const { addToWatchlist, removeFromWatchlist } = useStore.getState()

  const pick = (next) => { if (useDesk.getState().setSymbol(next)) close() }
  const suggestions = SUGGESTED.filter((s) => !watchlist.includes(s)).slice(0, 4)

  return (
    <>
      <form onSubmit={(e) => {
        e.preventDefault()
        const next = parseSymbol(query)
        if (!next) { setBad(true); return }
        typed = next
        pick(next)
      }}
      >
        <label className="sr-only" htmlFor="symbol-search">Ticker</label>
        <input
          id="symbol-search" className="input" autoFocus autoComplete="off" placeholder="Type a ticker, then Enter" maxLength={12}
          value={query} aria-invalid={bad} onChange={(e) => { setQuery(e.target.value); setBad(false) }}
        />
        {bad && <p className="error">That doesn’t look like a ticker.</p>}
      </form>
      <ul className="watchlist">
        {watchlist.map((s) => {
          const q = quotes[s]
          return (
            <li key={s}>
              <button type="button" className="menu-item" aria-current={s === symbol} onClick={() => pick(s)}>
                <span className="watch-name"><b>{shortSymbol(s)}</b><small>{symbolName(s)}</small></span>
                {q && <span className="watch-price num"><b>{price(q.price)}</b><small className={tone(q.changePct)}>{q.sim ? 'Simulated' : q.changePct == null ? '' : `${signed(q.changePct)}%`}</small></span>}
                {q === null && <small className="quiet">No price</small>}
              </button>
              <button type="button" className="icon-btn" aria-label={`Remove ${shortSymbol(s)}`} onClick={() => { removeFromWatchlist(s); catchFocus(() => document.getElementById('symbol-search')) }}><X size={15} /></button>
            </li>
          )
        })}
      </ul>
      {suggestions.length > 0 && (
        <div className="suggestions">
          <span className="small quiet">Add</span>
          {suggestions.map((s) => <button key={s} type="button" className="btn btn-small" onClick={() => { addToWatchlist(s); catchFocus(() => document.querySelector('.suggestions button') ?? document.getElementById('symbol-search')) }}>{s}</button>)}
        </div>
      )}
    </>
  )
}
