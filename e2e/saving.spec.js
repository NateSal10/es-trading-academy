// Two tabs, two devices and an older version of the app, all saving over each other.

import { test, expect, NOW, USER } from './fixtures'

const account = (patch) => ({ id: 'default-prop', name: 'Prop 50K', type: 'prop', startingBalance: 50000, rules: { dailyLoss: 1000, maxDrawdown: 2000, profitTarget: 3000, maxContracts: 3 }, carry: 0, peakFloor: 0, resetAt: null, ...patch })
const paper = account({ id: 'default-paper', name: 'Paper', type: 'paper', startingBalance: 10000, rules: null })
const trade = (id, pnl, date = '2026-12-17T15:00:00Z', patch) => ({ id, accountId: 'default-prop', symbol: 'ES=F', side: 'LONG', contracts: 1, entry: 6000, exit: 6000 + pnl / 50, pnl, r: pnl / 500, reason: 'manual', mode: 'live', date, ...patch })
let version = 0
const save = (db, trades, accounts = [account(), paper]) => {
  const updated_at = `2026-12-22T10:00:${String(version++ % 60).padStart(2, '0')}Z`
  db.tables.paper_accounts = { user_id: USER.id, trades, updated_at }
  db.tables.user_settings = { user_id: USER.id, indicators: { __workspace: { accounts, activeAccountId: 'default-prop' } }, updated_at }
}
const switcher = (page) => page.getByRole('button', { name: 'Switch account' })
const ids = (db) => db.trades.map((t) => t.id)

async function rename(page, from, to) {
  await page.getByRole('button', { name: 'Switch account' }).click()
  await page.getByRole('button', { name: 'Manage accounts' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('listitem').filter({ hasText: from }).getByRole('button', { name: 'Rename' }).click()
  await dialog.getByLabel('Account name').fill(to)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.keyboard.press('Escape')
}

test('two open tabs go quiet once a trade is saved', async ({ desk, market, page, db }) => {
  save(db, [trade('a', 700)])
  await desk.open()
  const other = await page.context().newPage()
  await other.goto('/#dashboard')
  await expect(switcher(other)).toContainText('$50,700')
  await desk.order({ stop: 10, target: 20 })
  await market.bar(6000, 6021, 6000, 6020)
  await expect.poll(() => db.trades.length).toBe(2)
  await expect(switcher(other)).toContainText('$51,700')
  await page.waitForTimeout(1500)
  const writes = db.writes.length
  await page.waitForTimeout(3000)
  expect(db.writes.length).toBe(writes)
})

test('a trade another device saves at the same moment is kept', async ({ desk, market, page, db }) => {
  save(db, [])
  await desk.open()
  await desk.order({ stop: 10, target: 20 })
  let beaten = false
  await page.context().route('**/rest/v1/paper_accounts**', async (route) => {
    if (route.request().method() !== 'GET' && !beaten) {
      beaten = true
      db.tables.paper_accounts = { ...db.tables.paper_accounts, trades: [trade('theirs', 100)], updated_at: '2026-12-22T15:30:59Z' }
    }
    return route.fallback()
  })
  await market.bar(6000, 6021, 6000, 6020)
  await expect.poll(async () => { await page.clock.runFor(1000); return db.trades.map((t) => t.pnl).sort() }).toEqual([100, 1000])
  await expect(switcher(page)).toContainText('$51,100')
})

test('renaming an account that was reset elsewhere keeps the reset', async ({ desk, page, db }) => {
  save(db, [trade('old', 500)])
  await desk.open('dashboard')
  await expect(switcher(page)).toContainText('$50,500')
  save(db, [trade('new', 300, '2026-12-22T14:00:00Z')], [account({ startingBalance: 100000, resetAt: '2026-12-22T13:00:00.000Z' }), paper])
  await rename(page, 'Prop 50K', 'My prop')
  await expect.poll(() => db.workspace.accounts[0]).toMatchObject({ name: 'My prop', startingBalance: 100000 })
  await expect(switcher(page)).toContainText('$100,300')
  expect(ids(db)).toEqual(['new'])
})

test('an old tab dropping the account list doesn’t lose names or balances', async ({ desk, page, db }) => {
  save(db, [trade('p', 500, undefined, { accountId: 'default-paper' }), trade('c', 200, undefined, { accountId: 'mine' })], [account(), paper, account({ id: 'mine', name: 'My funded' })])
  await desk.open('dashboard')
  await expect(switcher(page)).toContainText('$50,000')
  db.tables.user_settings = { user_id: USER.id, indicators: { vwap: true }, drawings: [], updated_at: '2026-12-22T15:00:00Z' }
  await page.reload()
  await expect.poll(() => db.workspace?.accounts.map((a) => a.name)).toEqual(['Prop 50K', 'Paper', 'My funded'])
  await switcher(page).click()
  await expect(page.locator('.account-row').filter({ hasText: 'My funded' })).toContainText('$50,200')
  await expect(page.locator('.account-row').filter({ hasText: 'Paper' })).toContainText('$10,500')
})

test('an account can’t be reset under an open trade', async ({ desk, page, db }) => {
  save(db, [trade('a', 200)])
  await desk.open()
  await desk.order({ stop: 10, target: 20 })
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await page.getByRole('button', { name: 'Switch account' }).click()
  await page.getByRole('button', { name: 'Manage accounts' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('listitem').filter({ hasText: 'Prop 50K' }).getByRole('button', { name: /Reset/ }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Close the trade on this account first.')
  expect(ids(db)).toEqual(['a'])
})

test('a reset holds when the trades fail to save, even for ones this device hadn’t heard of', async ({ desk, page, db }) => {
  save(db, [trade('mine', 500)])
  await desk.open('dashboard')
  await expect(switcher(page)).toContainText('$50,500')
  save(db, [trade('mine', 500), trade('phone', -900, '2026-12-22T14:00:00Z')])
  let failed = 0
  await page.context().route('**/rest/v1/paper_accounts**', (route) => (route.request().method() === 'PATCH' && !failed++ ? route.abort() : route.fallback()))
  await page.getByRole('button', { name: 'Switch account' }).click()
  await page.getByRole('button', { name: 'Manage accounts' }).click()
  const row = page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Prop 50K' })
  await row.getByRole('button', { name: 'Reset' }).click()
  await row.getByRole('button', { name: 'Reset account' }).click()
  await expect.poll(() => failed).toBe(1)
  await expect.poll(async () => { await page.clock.runFor(16000); return ids(db) }).toEqual([])
  await expect(switcher(page)).toContainText('$50,000')
})

test('an old tab saving over the trades doesn’t lose newer ones', async ({ desk, page, db }) => {
  save(db, [trade('a', 100), trade('new', 1000, '2026-12-22T14:00:00Z', { savedAt: '2026-12-22T14:00:00.000Z' })])
  await desk.open('dashboard')
  await expect(switcher(page)).toContainText('$51,100')
  const old = (id, pnl) => ({ ...trade(id, pnl), accountType: 'prop' })
  db.tables.paper_accounts = { ...db.tables.paper_accounts, trades: [old('a', 100), old('b', 50)], updated_at: '2026-12-22T15:31:00Z' }
  await page.reload()
  await expect(switcher(page)).toContainText('$51,150')
  await expect.poll(() => ids(db).sort()).toEqual(['a', 'b', 'new'])
})

test('with no room left on the device, people stay signed in and trades still reach the cloud', async ({ desk, market, page, db }) => {
  save(db, [trade('a', 100)])
  await desk.open()
  await expect(switcher(page)).toContainText('$50,100')
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    for (let size = 1 << 22; size >= 1; size = Math.floor(size / 2)) {
      for (let i = 0; ; i++) try { localStorage.setItem(`fill-${size}-${i}`, 'x'.repeat(size)) } catch { break }
    }
  })
  await page.reload()
  await desk.order({ stop: 10, target: 20 })
  await market.bar(6000, 6021, 6000, 6020)
  await expect.poll(() => db.trades.length).toBe(2)
  await expect(page.locator('.banner')).toBeHidden()
})

test.describe('the first open after upgrading', () => {
  const OTHER = { ...USER, id: '22222222-2222-4222-8222-222222222222', email: 'other@example.com' }
  const session = (user) => ({ access_token: `h.${btoa(JSON.stringify({ sub: user.id, exp: NOW + 86400 }))}.s`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: NOW + 86400, user })
  const old = [{ ...trade('one', 700), accountType: 'prop' }, { ...trade('two', 300, undefined, { accountId: 'mine' }), accountType: 'prop' }]
  const rows = () => ({
    user_settings: { user_id: USER.id, indicators: { vwap: true }, drawings: [], updated_at: '2026-04-20T10:00:00Z' },
    accounts: { user_id: USER.id, starting_balance: 50000, balance: 51000, peak_balance: 51000, daily_pnl: {} },
    paper_accounts: { user_id: USER.id, starting_balance: 10000, balance: 10000, trades: old, updated_at: null },
  })
  const upgrade = (page) => page.context().addInitScript((state) => {
    if (location.protocol === 'about:' || localStorage.getItem('upgraded')) return
    localStorage.setItem('upgraded', '1')
    localStorage.setItem('es-academy-v2', JSON.stringify({ version: 0, state }))
  }, {
    account: { startingBalance: 50000, balance: 51000, peakBalance: 51000 }, paperAccount: { startingBalance: 10000, balance: 10000, trades: old },
    namedAccounts: [{ id: 'mine', name: 'My funded', type: 'prop', startingBalance: 50000, balance: 50300, peakBalance: 50300 }], activeAccountId: 'mine', watchlist: ['ES=F'],
  })
  const signOut = async (page) => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.clock.runFor(5000)
  }
  const signIn = async (page, db, user) => {
    db.auth.token = { json: session(user) }
    await page.getByLabel('Email').fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('password1')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(switcher(page)).toBeVisible()
  }

  test('offline, nobody else gets this person’s accounts, and they get them back', async ({ desk, page, db }) => { // eslint-disable-line no-unused-vars
    const all = { [USER.id]: rows(), [OTHER.id]: { user_settings: null, accounts: null, paper_accounts: null } }
    await page.context().route('**/rest/v1/**', (route) => {
      const id = new URL(route.request().url()).searchParams.get('user_id')?.slice(3) ?? route.request().postDataJSON().user_id
      db.tables = all[id]
      return route.fallback()
    })
    await upgrade(page)
    db.failing = true
    await page.goto('/#dashboard')
    await expect(switcher(page)).toContainText('My funded')
    await signOut(page)
    db.failing = false
    await signIn(page, db, OTHER)
    await expect.poll(() => all[OTHER.id].user_settings?.indicators.__workspace.accounts.map((a) => a.name)).toEqual(['Prop 50K', 'Paper'])
    await expect.poll(() => all[OTHER.id].paper_accounts?.trades).toEqual([]) // saved just after the account list
    await signOut(page)
    await signIn(page, db, USER)
    await expect(switcher(page)).toContainText('My funded$50,300')
    await expect.poll(() => all[USER.id].user_settings.indicators.__workspace?.accounts.map((a) => a.name)).toContain('My funded')
    await expect.poll(() => all[USER.id].paper_accounts.trades.map((t) => t.id)).toEqual(['one', 'two'])
  })

  test('two tabs on a poor connection keep a trade made in one of them', async ({ desk, market, page, db }) => {
    db.tables = rows()
    await upgrade(page)
    const other = await page.context().newPage()
    await other.clock.install({ time: NOW * 1000 })
    let connected = false
    await page.route('**/rest/v1/**', (route) => (route.request().method() === 'GET' || connected ? route.fallback() : route.abort()))
    await other.route('**/rest/v1/**', (route) => (connected ? route.fallback() : route.abort()))
    await page.goto('/#practice')
    await other.goto('/#dashboard')
    await expect(switcher(page)).toContainText('$50,300')
    await desk.order({ stop: 10, target: 20 })
    await market.bar(6000, 6021, 6000, 6020)
    await expect(desk.result).toBeVisible()
    await expect(switcher(page)).toContainText('$51,300')
    connected = true
    await other.clock.runFor(16000)
    await expect.poll(async () => { await page.clock.runFor(16000); return db.trades.length }).toBe(3)
    await expect(switcher(other)).toContainText('$51,300')
    await expect(switcher(page)).toContainText('$51,300')
  })
})
