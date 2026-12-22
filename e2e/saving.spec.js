// Two tabs, two devices and an older version of the app, all saving over each other.

import { test, expect, USER } from './fixtures'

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
  await page.getByRole('button', { name: 'Manage accounts' }).first().click()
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
  await page.getByRole('button', { name: 'Manage accounts' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('listitem').filter({ hasText: 'Prop 50K' }).getByRole('button', { name: /Reset/ }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Close the trade on this account first.')
  expect(ids(db)).toEqual(['a'])
})
