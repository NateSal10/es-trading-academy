import { useEffect, useState } from 'react'
import { fetchQuote } from './feed'

/** Quotes for a list of symbols, refreshed while mounted. A null entry means no data was found. */
export function useQuotes(symbols) {
  const [quotes, setQuotes] = useState({})
  const key = symbols.join(',')
  useEffect(() => {
    let live = true
    const load = () => key.split(',').filter(Boolean).forEach(async (symbol) => {
      const quote = await fetchQuote(symbol)
      if (live) setQuotes((q) => (quote ? { ...q, [symbol]: quote } : symbol in q ? q : { ...q, [symbol]: null }))
    })
    load()
    const id = setInterval(load, 30000)
    return () => { live = false; clearInterval(id) }
  }, [key])
  return quotes
}
