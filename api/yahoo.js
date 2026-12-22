// Forwards chart requests to Yahoo Finance, which doesn't allow browsers to call it directly.
// Runs as a serverless function on Vercel, and inside the Vite server during development.

const PATH = /^\/v8\/finance\/chart\/([A-Za-z0-9.\-^=]{1,20})$/
const INTERVALS = new Set(['1m', '5m', '15m', '30m', '60m', '1d'])
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y'])

/** Work out the Yahoo URL for a request, or null if it isn't a chart request we make. */
export function upstreamUrl(requestUrl) {
  let url
  let pathname
  try {
    url = new URL(requestUrl.replace(/^\/api\/yahoo/, ''), 'http://localhost')
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  const symbol = PATH.exec(pathname)?.[1]
  const interval = url.searchParams.get('interval')
  const range = url.searchParams.get('range')
  if (!symbol || !INTERVALS.has(interval) || !RANGES.has(range)) return null
  const extended = url.searchParams.get('includePrePost') === 'true' ? '&includePrePost=true' : ''
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}${extended}`
}

export default async function handler(req, res) {
  const send = (status, body) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    // Several people on the same chart share one upstream request.
    res.setHeader('Cache-Control', status === 200 ? 'public, s-maxage=5, stale-while-revalidate=10' : 'no-store')
    res.end(JSON.stringify(body))
  }

  if (req.method !== 'GET') return send(405, { error: 'Only GET is supported' })
  const url = upstreamUrl(req.url)
  if (!url) return send(400, { error: 'Not a chart request' })

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    })
    const text = await response.text()
    let data
    try {
      data = JSON.parse(text)
    } catch {
      // Yahoo answers with a plain-text page when it rate-limits.
      return send(502, { error: 'Yahoo Finance sent something unreadable' })
    }
    send(response.status, data)
  } catch {
    send(502, { error: 'Yahoo Finance could not be reached' })
  }
}
