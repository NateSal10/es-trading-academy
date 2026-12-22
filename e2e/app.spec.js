import { test, expect, USER, NOW } from './fixtures'

const session = () => ({ access_token: `h.${btoa(JSON.stringify({ sub: USER.id, exp: NOW + 86400 * 30 }))}.s`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400 * 30, expires_at: NOW + 86400 * 30, user: USER })
const trade = (n, pnl, date, extra) => ({ id: `t${n}`, symbol: 'ES=F', side: 'LONG', contracts: 1, entry: 6000, exit: 6000 + pnl / 50, pnl, r: pnl > 0 ? 2 : -1, reason: pnl > 0 ? 'target' : 'stop', mode: 'live', accountId: 'default-prop', date, ...extra })
const save = (db, trades) => { db.tables.paper_accounts = { user_id: USER.id, starting_balance: 10000, balance: 10000, trades }; db.tables.user_settings = { user_id: USER.id, indicators: { __workspace: { accounts: [{ id: 'default-prop', name: 'Prop 50K', type: 'prop', startingBalance: 50000 }, { id: 'default-paper', name: 'Paper', type: 'paper', startingBalance: 10000 }] } } } }
const menu = (page) => page.getByRole('button', { name: 'Menu', exact: true })
const balance = (page) => page.getByRole('button', { name: 'Switch account' })

test.describe('dashboard', () => {
  test('figures come from the trades', async ({ desk, db, page }) => {
    save(db, [
      trade(1, 1000, '2026-12-17T15:00:00Z'), trade(2, -500, '2026-12-18T15:00:00Z'),
      trade(3, 0, '2026-12-18T16:00:00Z'), trade(4, 300, '2026-12-21T23:30:00Z'), // after 6 PM ET, so it belongs to the 22nd
    ])
    await desk.open('dashboard')
    await expect(page.getByTestId('balance')).toHaveText('$50,800')
    await expect(page.locator('.overview')).toContainText('Floor $49,000')
    const limit = (name) => page.locator('.limits > div').filter({ hasText: name })
    await expect(limit('Left to lose today')).toContainText('$1,000')
    await expect(limit('Left to lose in total')).toContainText('$1,800 before $49,000')
    await expect(limit('Left to make')).toContainText('$2,200 to reach $53,000')
    await expect(page.locator('.overview')).toContainText('+$300 today')
    await page.getByRole('tab', { name: 'Statistics' }).click()
    const row = (name) => page.locator('.record dl > div').filter({ hasText: name })
    await expect(row('2 won, 1 lost, 1 even')).toContainText('Win rate67%')
    await expect(row('profit factor')).toContainText('$2.60')
    await expect(row('Average loss').locator('dd')).toHaveText('−$500')
    await page.getByRole('tab', { name: 'Statistics' }).press('ArrowLeft')
    await expect(page.getByRole('tab', { name: 'Calendar' })).toBeFocused()
    await expect(page.getByRole('button', { name: /Tuesday, December 22\. \+\$300, 1 trade/ })).toBeVisible()
    await page.getByRole('button', { name: /Friday, December 18/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Friday, December 18' })
    await expect(dialog).toContainText('−$500 from 2 trades')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('deleting a trade can be undone', async ({ desk, db, page }) => {
    save(db, [trade(1, 1000, '2026-12-17T15:00:00Z'), trade(2, -500, '2026-12-18T15:00:00Z')])
    await desk.open('dashboard')
    await page.locator('.trade-row').first().click()
    await expect(page.locator('.trade-detail')).toContainText('Stopped out. In at 6,000.00, out at 5,990.00.')
    await page.getByRole('button', { name: 'Delete trade' }).click()
    await expect(page.getByTestId('balance')).toHaveText('$51,000')
    await expect.poll(() => db.trades.length).toBe(1)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByTestId('balance')).toHaveText('$50,500')
    await expect.poll(() => db.trades.length).toBe(2)
  })

  test('a new account shows where to start', async ({ desk, page }) => {
    await desk.open('dashboard')
    await expect(page.getByRole('heading', { name: 'No trades on this account yet' })).toBeVisible()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
    await page.getByRole('button', { name: 'Take a practice trade' }).click()
    await expect(page.locator('.ticket-start')).toBeVisible()
  })
})

test('accounts can be created, renamed, reset and deleted', async ({ desk, db, page }) => {
  save(db, [trade(1, 1000, '2026-12-17T15:00:00Z')])
  await desk.open('dashboard')
  const dialog = await desk.accounts()
  await dialog.getByRole('button', { name: 'New account' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('Funded 100K')
  await desk.fill(dialog, 'Starting balance', 100000)
  await expect(dialog.getByLabel('Daily loss limit', { exact: true })).toHaveValue('2,000')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  await expect(balance(page)).toContainText('Funded 100K$100,000')
  const row = (name) => dialog.getByRole('listitem').filter({ hasText: name })
  await row('Funded 100K').getByRole('button', { name: 'Rename' }).click()
  await dialog.getByLabel('Account name').fill('Big one')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(balance(page)).toContainText('Big one')
  await row('Big one').getByRole('button', { name: 'Delete' }).click()
  await row('Big one').getByRole('button', { name: 'Delete account' }).click()
  await expect(balance(page)).toContainText('Prop 50K$51,000')
  await row('Prop 50K').getByRole('button', { name: 'Reset' }).click()
  await expect(row('Prop 50K')).toContainText('removes 1 trade')
  await row('Prop 50K').getByRole('button', { name: 'Reset account' }).click()
  await expect(balance(page)).toContainText('$50,000')
  await expect.poll(() => db.trades.length).toBe(0)
  await page.clock.fastForward(1500)
  await expect.poll(() => db.workspace.accounts.map((a) => a.name)).toEqual(['Prop 50K', 'Paper'])
})

test.describe('saving', () => {
  test('a failed save is kept, shown and retried', async ({ desk, market, db, page }) => {
    await desk.open()
    await expect.poll(() => db.writes.length).toBeGreaterThan(0)
    await desk.order({ stop: 10, target: 20 })
    db.failing = true
    await market.bar(6000, 6021, 6000, 6020)
    await expect(desk.result).toBeVisible()
    await menu(page).click()
    await expect(page.getByTestId('save-state')).toContainText('Couldn’t save')
    db.failing = false
    await page.clock.fastForward(16000)
    await expect(page.getByTestId('save-state')).toContainText('All changes saved')
    expect(db.trades).toHaveLength(1)
  })

  test('offline at start: nothing is overwritten, and new work joins what was saved', async ({ desk, market, db, page }) => {
    save(db, [trade(1, 1000, '2026-12-17T15:00:00Z')])
    db.failing = true
    await desk.open('dashboard')
    await expect(page.getByRole('heading', { name: 'Your data didn’t load' })).toBeVisible()
    expect(db.trades).toHaveLength(1)
    db.failing = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByTestId('balance')).toHaveText('$51,000')
    db.failing = true
    await page.reload()
    await expect(page.locator('.banner')).toContainText('Your saved data can’t be reached')
    await page.goto('/#practice')
    await desk.order({ stop: 10, target: 20 })
    await market.bar(6000, 6021, 6000, 6020)
    await expect(desk.result).toBeVisible()
    db.tables.paper_accounts.trades.push(trade(2, 200, '2026-12-18T15:00:00Z')) // from another device
    db.failing = false
    await page.clock.fastForward(16000) // it tries again by itself
    await expect(page.locator('.banner')).toBeHidden()
    await expect(balance(page)).toContainText('$52,200')
    await expect.poll(() => db.trades.length).toBe(3)
  })

  test('the next person on this device starts clean', async ({ desk, db, page }) => {
    save(db, [trade(1, 1000, '2026-12-17T15:00:00Z')])
    await desk.open('dashboard')
    await expect(page.getByTestId('balance')).toHaveText('$51,000')
    await menu(page).click()
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(db.trades).toHaveLength(1)
    const other = { ...USER, id: '22222222-2222-4222-8222-222222222222', email: 'other@example.com' }
    db.tables = { user_settings: null, accounts: null, paper_accounts: null }
    db.auth.token = { json: { ...session(), user: other } }
    await page.getByLabel('Email').fill(other.email)
    await page.getByLabel('Password', { exact: true }).fill('password1')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(balance(page)).toContainText('$50,000')
    await expect.poll(() => db.tables.paper_accounts?.trades).toEqual([])
  })

  test('chart settings and drawings come back', async ({ desk, db, page }) => {
    await desk.open()
    await page.getByRole('button', { name: 'Indicators' }).click()
    await page.getByLabel('EMA 50').check()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Draw' }).click()
    await page.getByRole('button', { name: 'Horizontal line' }).click()
    await page.locator('.chart-canvas').click({ position: { x: 400, y: 200 } })
    await page.clock.fastForward(1500)
    await expect.poll(() => db.tables.user_settings?.drawings?.length).toBe(1)
    expect(db.tables.user_settings.indicators.ema50).toBe(true)
    await page.evaluate(() => localStorage.removeItem('es-academy-v2'))
    await page.reload()
    await expect(page.locator('.chart-readout')).toContainText('EMA 50')
  })
})

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('sign in, with a clear message when it fails', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    db.auth.token = { status: 400, json: { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('wrong')
    const go = page.getByRole('button', { name: 'Sign in', exact: true })
    await go.click()
    await expect(page.getByRole('alert')).toHaveText('That email and password don’t match.')
    db.auth.token = { status: 504, json: { msg: 'Processing this request timed out' } }
    await go.click()
    await expect(page.locator('.auth').getByRole('alert')).toContainText('The sign-in service is having trouble (error 504)')
    db.auth.token = { json: session() }
    await go.click()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
  })

  test('sign up and forgotten password say what happens next', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    db.auth.signup = { json: { ...USER, identities: [] } }
    db.auth.recover = { json: {} }
    await page.getByRole('button', { name: 'Create an account' }).click()
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.locator('.auth').getByRole('status')).toContainText('Check trader@example.com')
    await page.getByRole('button', { name: 'Back to sign in' }).click()
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.locator('.auth').getByRole('status')).toContainText('a reset link is on its way')
  })

  test('a reset link asks for a new password before anything else', async ({ desk, page }) => {
    const s = session()
    await page.goto(`/#access_token=${s.access_token}&refresh_token=r&expires_in=2592000&expires_at=${s.expires_at}&token_type=bearer&type=recovery`)
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await page.getByLabel('New password').fill('brand-new-one')
    await page.getByRole('button', { name: 'Save password' }).click()
    await expect(balance(page)).toBeVisible()
    expect(desk).toBeTruthy()
  })
})

test('search opens pages and symbols from the keyboard', async ({ desk, page }) => {
  await desk.open('dashboard')
  await expect(balance(page)).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.keyboard.type('nasdaq')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Change symbol' })).toContainText('NQ')
  await expect(page.locator('.symbol-button')).toContainText('24,000.00')
  await page.keyboard.press('Control+k')
  await page.keyboard.type('backtest')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Backtest' })).toBeVisible()
})

test('without a price feed, futures say they are simulated', async ({ desk, market, page }) => {
  market.mode = 'down'
  await desk.open()
  await expect(page.locator('.toolbar, .desk')).toContainText([/[Ss]imulated/])
})

test.describe('backtest', () => {
  test('runs, sorts, filters, focuses and exports', async ({ desk, page }) => {
    await desk.open('backtest')
    await page.getByRole('radio', { name: '1m' }).click()
    await page.getByRole('button', { name: 'Remove rule 2' }).click()
    const form = page.getByRole('form', { name: 'Rules' })
    await desk.fill(form, 'Stop loss', 3)
    await desk.fill(form, 'Target', 3)
    await page.getByRole('button', { name: 'Run backtest' }).click()
    await expect(page.getByRole('img', { name: /Balance over the test/ })).toBeVisible()
    await page.getByRole('tab', { name: 'Trades' }).click()
    const rows = page.locator('.backtest-trades tbody tr')
    await expect(rows.first()).toBeVisible()
    const net = async () => Number((await page.getByTestId('backtest-net').textContent()).replace('−', '-').replace(/[+$,]/g, ''))
    const profits = async () => (await rows.locator('td:nth-child(4)').allTextContents()).map((t) => Number(t.replace('−', '-').replace(/[+$,]/g, '')))
    const all = await profits()
    expect(all.reduce((a, b) => a + b, 0)).toBeCloseTo(await net(), 2)
    await page.getByRole('button', { name: 'Profit', exact: true }).click()
    expect(await profits()).toEqual([...all].sort((a, b) => a - b))
    await page.getByRole('radio', { name: 'Won' }).click()
    expect((await profits()).every((p) => p > 0)).toBe(true)
    await page.getByRole('radio', { name: 'All' }).click()
    await rows.first().click()
    await expect(page.getByRole('heading', { name: /ES, trade \d+/ })).toBeVisible()
    await page.getByRole('button', { name: 'Show all trades' }).press('Enter')
    await expect(page.getByLabel('Show candles as')).toBeFocused()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download CSV' }).click()
    expect((await download).suggestedFilename()).toBe('backtest-es-1m.csv')
    await desk.fill(form, 'Target', 5)
    await expect(page.locator('.results')).toContainText('You’ve changed the rules since this run')
  })

  test('says what is wrong with a rule and remembers the draft', async ({ desk, page }) => {
    await desk.open('backtest')
    const form = page.getByRole('form', { name: 'Rules' })
    await form.getByLabel('Period', { exact: true }).fill('')
    await expect(form.getByRole('alert').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Run backtest' })).toBeDisabled()
    await expect(form).toContainText('Rule 1 needs fixing first.')
    await desk.fill(form, 'Period', 50)
    await page.getByRole('link', { name: 'Practice' }).click()
    await page.getByRole('link', { name: 'Backtest' }).click()
    await expect(form.getByLabel('Period', { exact: true })).toHaveValue('50')
  })
})

for (const width of [360, 768, 1024]) {
  test(`nothing scrolls sideways at ${width}px`, async ({ desk, db, page }) => {
    await page.setViewportSize({ width, height: 800 })
    save(db, Array.from({ length: 14 }, (_, i) => trade(i, i % 3 ? 400 : -300, `2026-12-${String(1 + i).padStart(2, '0')}T15:00:00Z`)))
    for (const tab of ['dashboard', 'practice', 'backtest']) {
      await desk.open(tab)
      await page.waitForTimeout(400)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), tab).toBeLessThanOrEqual(width)
    }
    await desk.open()
    await desk.order({ contracts: 2 })
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await expect(page.locator('.position-chip')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'with a position on').toBeLessThanOrEqual(width)
    const inside = await page.getByRole('button', { name: 'Menu', exact: true }).boundingBox()
    expect(inside.x + inside.width).toBeLessThanOrEqual(width)
  })
}

test('nothing scrolls sideways on a phone with text at twice the size', async ({ desk, db, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const chrome = await page.context().newCDPSession(page)
  await chrome.send('Page.enable')
  await chrome.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
  save(db, Array.from({ length: 6 }, (_, i) => trade(i, i % 3 ? 400 : -300, `2026-12-${String(1 + i).padStart(2, '0')}T15:00:00Z`)))
  for (const tab of ['dashboard', 'practice', 'backtest']) {
    await desk.open(tab)
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), tab).toBeLessThanOrEqual(390)
  }
  await desk.open()
  await desk.order({ contracts: 2 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'with a position on').toBeLessThanOrEqual(390)
})
