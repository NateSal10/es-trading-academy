// A stand-in backend. `market` is a futures market the test moves by hand, `db` is a Supabase
// project held in memory, and `desk` drives the trading page the way a person would.

import { test as base, expect } from '@playwright/test'

export const NOW = Date.parse('2026-12-22T15:30:00Z') / 1000 // Tuesday, 10:30 AM in New York
export const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'trader@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }

const SECONDS = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '60m': 3600, '1d': 86400 }

class Market {
  constructor(page) {
    this.page = page
    this.mode = 'ok' // 'ok' | 'down' | 'missing'
    this.now = NOW
    this.requests = []
    // Everything since Sunday's open: quiet, between 5990 and 6010, ending flat at exactly 6000.
    this.bars = []
    for (let t = NOW - 3600 * 60; t <= NOW; t += 60) {
      const et = new Date((t - 5 * 3600) * 1000)
      const [day, hour] = [et.getUTCDay(), et.getUTCHours()]
      if (hour === 17 || day === 6 || (day === 0 && hour < 18)) continue
      const left = (NOW - t) / 60
      const at = (m) => (m < 1 ? 6000 : Math.round((6000 + Math.sin(m / 40) * Math.min(8, m / 20)) * 4) / 4)
      const [open, close] = [at(left + 1), at(left)]
      this.bars.push({ time: t, open, close, high: Math.max(open, close) + 0.25, low: Math.min(open, close) - 0.25, volume: 100 })
    }
  }

  get last() { return this.bars.at(-1).close }

  /** Print a new 1-minute bar and let the app see it. */
  async bar(open, high, low, close) {
    this.now += 60
    this.bars.push({ time: this.now, open, high, low, close, volume: 100 })
    await this.pass(60)
  }

  /** Move the newest bar without starting another. */
  async tick(price) {
    const bar = this.bars.at(-1)
    bar.close = price
    bar.high = Math.max(bar.high, price)
    bar.low = Math.min(bar.low, price)
    await this.pass(11)
  }

  /** Let time go by so the app polls, then wait for it to have the current price. */
  async pass(seconds) {
    const before = this.requests.length
    await this.page.clock.fastForward(seconds * 1000)
    if (this.mode === 'ok') await expect.poll(() => this.requests.slice(before).some((r) => r.includes('interval=1m'))).toBe(true)
    await this.page.waitForTimeout(80)
  }

  respond(url) {
    const seconds = SECONDS[url.searchParams.get('interval')]
    const scale = url.pathname.includes('NQ') ? 4 : 1
    const out = []
    for (const b of this.bars) {
      const time = Math.floor(b.time / seconds) * seconds
      const last = out.at(-1)
      if (last?.time !== time) out.push({ ...b, time })
      else {
        last.high = Math.max(last.high, b.high)
        last.low = Math.min(last.low, b.low)
        last.close = b.close
        last.volume += b.volume
      }
    }
    const pick = (k) => out.map((b) => b[k] * (k === 'volume' ? 1 : scale))
    return { chart: { error: null, result: [{
      meta: { regularMarketPrice: this.last * scale, chartPreviousClose: 5970 * scale },
      timestamp: out.map((b) => b.time),
      indicators: { quote: [{ open: pick('open'), high: pick('high'), low: pick('low'), close: pick('close'), volume: pick('volume') }] },
    }] } }
  }
}

class Database {
  constructor() {
    this.tables = { user_settings: null, accounts: null, paper_accounts: null }
    this.writes = []
    this.failing = false
    this.auth = {}
    this.functions = ['delete_my_account']
    this.calls = []
  }

  get trades() { return this.tables.paper_accounts?.trades ?? [] }
  get workspace() { return this.tables.user_settings?.indicators?.__workspace }
}

class Desk {
  constructor(page) {
    this.page = page
    this.ticket = page.getByRole('form', { name: 'Order ticket' })
    this.position = page.getByTestId('open-position')
    this.working = page.getByTestId('working-order')
    this.result = page.getByTestId('trade-result')
  }

  async open(hash = 'practice') {
    await this.page.goto(`/#${hash}`)
    if (hash === 'practice') await expect(this.page.getByRole('button', { name: 'Buy' }).or(this.position).or(this.working).or(this.result).first()).toBeVisible()
  }

  async fill(scope, label, value) {
    const field = scope.getByLabel(label, { exact: true })
    await field.fill(String(value))
    await field.press('Tab')
  }

  async accounts() {
    await this.page.getByRole('button', { name: 'Switch account' }).click()
    await this.page.getByRole('button', { name: 'Manage accounts' }).click()
    return this.page.getByRole('dialog')
  }

  /** Change the kind of order on the ticket. */
  async type(name) {
    await this.ticket.getByRole('button', { name: /^Order type/ }).click()
    await this.ticket.getByRole('radio', { name, exact: true }).click()
  }

  /** Fill in the ticket and send it. */
  async order({ side = 'Buy', type = 'Market', contracts, entry, trigger, stop, target, trail }) {
    await this.page.locator('.ticket-start').getByRole('button', { name: side }).click()
    if (type !== 'Market') await this.type(type)
    if (trigger != null) await this.fill(this.ticket, 'Trigger price', trigger)
    if (entry != null) await this.fill(this.ticket, type === 'Stop' ? 'Stop price' : 'Limit price', entry)
    if (contracts != null) await this.fill(this.ticket, 'Contracts', contracts)
    if (stop != null) await this.fill(this.ticket, 'Stop loss', stop)
    if (target != null) await this.fill(this.ticket, 'Target', target)
    if (trail != null) {
      await this.ticket.getByLabel('Trail the stop behind price').check()
      await this.fill(this.ticket, 'Trail distance', trail)
    }
    await this.send()
  }

  send() { return this.ticket.locator('.card-send').click() }
}

export const test = base.extend({
  signedIn: [true, { option: true }],
  market: async ({ page }, use) => { await use(new Market(page)) },
  // eslint-disable-next-line no-empty-pattern
  db: async ({}, use) => { await use(new Database()) },
  errors: async ({ page }, use) => {
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Saving failed|Loading saved data failed|Deleting the account failed/.test(m.text())) errors.push(m.text()) })
    await use(errors)
  },
  page: async ({ page, signedIn }, use) => {
    await page.clock.install({ time: NOW * 1000 })
    if (signedIn) {
      await page.addInitScript(([user, now]) => {
        if (location.protocol === 'about:' || sessionStorage.getItem('seeded')) return
        sessionStorage.setItem('seeded', '1')
        localStorage.setItem('sb-e2e-auth-token', JSON.stringify({ access_token: `h.${btoa(JSON.stringify({ sub: user.id, exp: now + 86400 * 30 }))}.s`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400 * 30, expires_at: now + 86400 * 30, user }))
      }, [USER, NOW])
    }
    await use(page)
  },
  desk: async ({ page, market, db, errors }, use) => {
    await page.context().route('**/api/yahoo/**', async (route) => {
      market.requests.push(route.request().url())
      if (market.mode === 'down') return route.abort()
      if (market.mode === 'missing') return route.fulfill({ status: 404, json: { chart: { result: null, error: { code: 'Not Found' } } } })
      return route.fulfill({ json: market.respond(new URL(route.request().url())) })
    })
    await page.context().route('https://e2e.supabase.co/rest/v1/**', async (route) => {
      const request = route.request()
      const table = new URL(request.url()).pathname.split('/').pop()
      if (request.url().includes('/rpc/')) {
        db.calls.push(table)
        if (db.failing || !db.functions.includes(table)) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: `Could not find the function public.${table}` } })
        db.tables = { user_settings: null, accounts: null, paper_accounts: null }
        return route.fulfill({ status: 204, body: '' })
      }
      if (db.failing) return route.fulfill({ status: 500, json: { message: 'down' } })
      if (request.method() === 'GET') return route.fulfill({ json: db.tables[table] ? [db.tables[table]] : [] })
      const row = request.postDataJSON()
      const now = db.tables[table]
      if (request.method() === 'PATCH') {
        // An update only lands on the version of the row it names.
        const version = new URL(request.url()).searchParams.get('updated_at')
        if (!now || version !== (now.updated_at == null ? 'is.null' : `eq.${now.updated_at}`)) return route.fulfill({ json: [] })
      } else if (now && !(request.headers().prefer ?? '').includes('merge-duplicates')) {
        return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value' } })
      }
      db.tables[table] = { ...now, ...row }
      db.writes.push({ table, row })
      return route.fulfill({ status: 201, json: [{ user_id: row.user_id }] })
    })
    await page.context().route('https://e2e.supabase.co/auth/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.split('/auth/v1/')[1]
      const reply = db.auth[path] ?? (path === 'logout' ? { status: 204, body: '' } : { json: USER })
      return route.fulfill(typeof reply === 'function' ? reply(route.request()) : reply)
    })
    await use(new Desk(page))
    expect(errors, 'no errors in the console').toEqual([])
  },
})

export { expect }
