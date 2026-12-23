// Forwards chart requests to Yahoo Finance, which doesn't allow browsers to call it directly.
// Runs as a serverless function on Vercel, and inside the Vite server during development.
//
// Anyone on the internet can call this, so it only ever fetches a chart, in the few shapes the app
// uses, and only so often for any one visitor.

const PATH = /^\/v8\/finance\/chart\/([A-Za-z0-9.\-^=]{1,20})$/
const INTERVALS = new Set(['1m', '5m', '15m', '30m', '60m', '1d'])
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y'])
const HOSTS = ['query1', 'query2'] // the same service twice, for when one is having a bad day
const TIMEOUT = 5000

/** Work out what to ask Yahoo for, or null if it isn't a chart request we make. */
export function upstreamPath(requestUrl) {
  let url
  let pathname
  try {
    url = new URL(requestUrl.replace(/^\/api\/yahoo/, ''), 'http://localhost')
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  const symbol = PATH.exec(pathname)?.[1]
  const { interval, range, includePrePost, ...others } = Object.fromEntries(url.searchParams)
  if (!symbol || !INTERVALS.has(interval) || !RANGES.has(range)) return null
  // Answers are cached by address, so a made-up extra would get past the cache every time. Vercel
  // itself adds the part of the path it matched.
  if (Object.values(others).some((value) => `/${value}` !== pathname)) return null
  const extended = includePrePost === 'true' ? '&includePrePost=true' : ''
  return `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}${extended}`
}

// Each visitor may ask this many times a minute. An open chart needs about 30, so this leaves room
// for a household or an office sharing one address. Only what the cache couldn't answer counts.
const LIMIT = 300
const visits = new Map()
let minute = 0

/** Has this visitor asked too often? Kept in memory and forgotten each minute. */
export function tooMany(visitor, now = Date.now()) {
  if (Math.floor(now / 60000) !== minute) {
    minute = Math.floor(now / 60000)
    visits.clear()
  }
  const count = (visits.get(visitor) ?? 0) + 1
  visits.set(visitor, count)
  return count > LIMIT
}

async function ask(path) {
  let answer = null
  for (const host of HOSTS) {
    try {
      const response = await fetch(`https://${host}.finance.yahoo.com${path}`, {
        signal: AbortSignal.timeout(TIMEOUT),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      })
      // Yahoo answers with a plain-text page when it rate-limits, which this throws on.
      answer = { status: response.status, data: await response.json() }
      if (response.status < 500 && response.status !== 429) return answer
    } catch { /* try the other one */ }
  }
  return answer
}

export default async function handler(req, res) {
  const send = (status, body, cache = 'no-store') => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', cache)
    res.end(JSON.stringify(body))
  }

  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return send(405, { error: 'Only GET is supported' }) }
  const path = upstreamPath(req.url)
  if (!path) return send(400, { error: 'Not a chart request' })
  // Vercel sets this header itself, so a visitor can't pretend to be someone else.
  if (tooMany(req.headers?.['x-real-ip'] ?? 'local')) {
    res.setHeader('Retry-After', '60')
    return send(429, { error: 'Too many requests. Try again in a minute.' })
  }

  const answer = await ask(path)
  if (!answer) return send(502, { error: 'Yahoo Finance could not be reached' })
  // Everyone on the same chart shares one request. A ticker that doesn't exist won't start to soon.
  if (answer.status === 200) return send(200, answer.data, `public, s-maxage=${path.includes('interval=1m') ? 5 : 15}, stale-while-revalidate=10`)
  if (answer.status === 404 || answer.status === 422) return send(answer.status, { error: 'No such chart' }, 'public, s-maxage=300')
  return send(502, { error: 'Yahoo Finance is having trouble' })
}
