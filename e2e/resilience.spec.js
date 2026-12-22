// What happens when things go wrong or happen at once: outages, reloads, two tabs, old data, fast
// fingers, small screens and no mouse.

import { test, expect, NOW, USER } from './fixtures'

const trade = (n, pnl, date) => ({ id: `t${n}`, accountId: 'default-prop', symbol: 'ES=F', side: 'LONG', contracts: 1, entry: 6000, exit: 6000 + pnl / 50, pnl, r: pnl / 500, reason: 'manual', mode: 'live', date })
const save = (db, trades) => { db.tables.paper_accounts = { user_id: USER.id, trades, accounts: null } }
const start = (page) => page.locator('.ticket-start')

test.describe('prices go missing', () => {
  test('an open trade can’t be closed at an old price, and catches up afterwards', async ({ desk, market, page, db }) => {
    await desk.open()
    await desk.order({ stop: 10, target: 20 })
    market.mode = 'down'
    await page.clock.runFor(80000)
    await expect(desk.position).toContainText('Prices have stopped updating')
    await expect(desk.position.getByRole('button', { name: /^Close 1/ })).toBeDisabled()
    await expect(desk.position.getByLabel('Stop loss', { exact: true })).toBeDisabled()
    market.bars.push({ time: market.now += 60, open: 6000, high: 6001, low: 5985, close: 5987, volume: 1 }, { time: market.now += 60, open: 5987, high: 6030, low: 5987, close: 6028, volume: 1 })
    market.mode = 'ok'
    await market.pass(60)
    await expect(desk.result).toContainText('Stopped out')
    await expect.poll(() => db.trades).toMatchObject([{ exit: 5990, pnl: -500 }])
  })

  test('a trade whose prices never return can be dropped without a result', async ({ desk, market, page, db }) => {
    await desk.open()
    await desk.order({ stop: 10, target: 20 })
    market.mode = 'down'
    await page.reload()
    await expect(desk.position).toContainText('Waiting for')
    await expect(page.getByTestId('open-pnl')).toHaveText('–')
    await desk.position.getByRole('button', { name: 'Drop this trade' }).click()
    await page.getByRole('dialog', { name: 'Drop this trade?' }).getByRole('button', { name: 'Drop trade' }).click()
    await expect(desk.position).toBeHidden()
    expect(db.trades).toEqual([])
  })
})

test.describe('fast hands', () => {
  test('double-clicking Buy opens a buy ticket, not a sell', async ({ desk, page }) => {
    await desk.open()
    for (const name of ['Buy', 'Sell']) {
      await start(page).getByRole('button', { name }).dblclick()
      await expect(desk.ticket.getByRole('radio', { name, exact: true })).toHaveAttribute('aria-checked', 'true')
      await desk.ticket.getByRole('button', { name: 'Discard' }).click()
    }
  })

  test('double-clicking the send button places one order', async ({ desk, market, page, db }) => {
    await desk.open()
    await start(page).getByRole('button', { name: 'Buy' }).click()
    await page.clock.runFor(500)
    await desk.ticket.locator('.card-send').dblclick()
    await expect(desk.position).toContainText('Long 1 ES')
    await market.bar(6000, 6000, 5900, 5900)
    await expect.poll(() => db.trades.length).toBe(1)
  })

  test('letters press the buttons on screen, and nothing else', async ({ desk, market, page }) => {
    await desk.open()
    await expect(start(page).getByRole('button', { name: 'Sell' })).toBeEnabled()
    await page.keyboard.press('s')
    await expect(desk.ticket).toHaveAttribute('data-side', 'SHORT')
    await page.clock.runFor(500)
    await page.keyboard.press('b')
    await expect(desk.ticket).toHaveAttribute('data-side', 'LONG')
    await desk.send()
    await page.keyboard.press('s')
    await expect(desk.position).toContainText('Long 1 ES')
    await market.bar(6000, 6100, 6000, 6100)
    await expect(desk.result).toBeVisible()
    await page.keyboard.press('b')
    await expect(desk.result).toBeVisible() // the result isn't lost
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByLabel('Single-key shortcuts').uncheck()
    await page.keyboard.press('Escape')
    await desk.result.getByRole('button', { name: 'New order' }).click()
    await page.keyboard.press('b')
    await expect(start(page)).toBeVisible()
  })
})

test('a waiting order moves with its line, and keeps its stop and target distance', async ({ desk, market, page }) => {
  await desk.open()
  await desk.order({ type: 'Limit', entry: 5990, stop: 10, target: 20 })
  await desk.fill(desk.working, 'Limit price', 5992)
  await expect(desk.working.getByLabel('Stop loss', { exact: true })).toHaveValue('5,982.00')
  await expect(desk.working.getByLabel('Target', { exact: true })).toHaveValue('6,012.00')
  await market.bar(5999, 5999, 5991, 5995)
  await expect(desk.position).toContainText('In at 5,992.00')
  await market.bar(5995, 5996, 5981, 5983)
  await expect(page.getByTestId('result-pnl')).toHaveText('−$500')
})

test('a trade can be placed, protected and closed with only the keyboard', async ({ desk, market, page, db }) => {
  await desk.open()
  await start(page).getByRole('button', { name: 'Sell' }).focus()
  await page.keyboard.press('Enter')
  await expect(desk.ticket.getByRole('radio', { name: 'Sell', exact: true })).toBeFocused()
  await desk.ticket.getByLabel('Contracts', { exact: true }).focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(desk.position).toBeFocused()
  await expect(desk.position).toContainText('Short 2 ES')
  await market.tick(5995)
  await desk.position.getByRole('button', { name: 'Move stop to entry' }).press('Enter')
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,000.00')
  await desk.position.getByRole('button', { name: /^Close 2 contracts at/ }).press('Enter')
  await expect(desk.result).toBeFocused()
  await expect.poll(() => db.trades).toMatchObject([{ side: 'SHORT', contracts: 2, pnl: 500, reason: 'manual' }])
})

test('two tabs share one trade and record it once', async ({ desk, market, page, db }) => {
  await desk.open()
  const other = await page.context().newPage()
  await other.goto('/#practice')
  await expect(start(other)).toBeVisible()
  await desk.order({ stop: 10, target: 20 })
  await expect(other.getByTestId('open-position')).toContainText('Long 1 ES')
  await expect(start(other)).toBeHidden()
  await market.bar(6000, 6021, 6000, 6020)
  await expect(other.getByTestId('open-position')).toBeHidden()
  await expect(other.getByRole('button', { name: 'Switch account' })).toContainText('$51,000')
  await page.clock.runFor(3000)
  await expect.poll(() => db.trades.length).toBe(1)
  await expect(desk.position).toBeHidden()
})

test('a replay and its trade survive a reload', async ({ desk, page, db }) => {
  await desk.open()
  await page.getByRole('radio', { name: '1m', exact: true }).click()
  await page.getByRole('button', { name: 'Replay' }).click()
  await page.getByRole('button', { name: 'Forward 1 candle' }).click()
  await desk.order({ stop: 50, target: 90 })
  await page.reload()
  await expect(page.locator('.replay-time')).toHaveText('Mon, Dec 21, 9:31 AM')
  await expect(desk.position).toContainText('Long 1 ES')
  await desk.position.getByRole('button', { name: /^Close 1/ }).click()
  await expect.poll(() => db.trades).toMatchObject([{ mode: 'replay' }])
})

test('signing out offline says what would be lost, and keeps it for next time', async ({ desk, market, page, db }) => {
  await desk.open()
  await expect.poll(() => db.writes.length).toBeGreaterThan(0)
  await desk.order({ stop: 10, target: 20 })
  db.failing = true
  await market.bar(6000, 6021, 6000, 6020)
  await expect(desk.result).toBeVisible()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.clock.runFor(5000)
  await expect(page.locator('.toast').last()).toContainText('kept on this device and will be saved when you sign in here again')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  db.failing = false
  db.auth.token = { json: { access_token: `h.${Buffer.from(JSON.stringify({ sub: USER.id, exp: NOW + 86400 * 30 })).toString('base64')}.s`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400 * 30, expires_at: NOW + 86400 * 30, user: USER } }
  await page.getByLabel('Email').fill(USER.email)
  await page.getByLabel('Password', { exact: true }).fill('password1')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Switch account' })).toContainText('$51,000')
  await expect.poll(() => db.trades.length).toBe(1)
})

test('data from the old version is carried over', async ({ desk, page, db }) => {
  db.tables.paper_accounts = { user_id: USER.id, balance: 50700, trades: [{ id: 1, pnl: 700, accountType: 'prop', symbol: 'ES=F', side: 'LONG', contracts: 1, entry: 5000, exit: 5014, date: '2026-01-05T15:00:00Z' }] }
  await desk.open('dashboard')
  await expect(page.getByTestId('balance')).toHaveText('$50,700')
  await expect(page.locator('.trade-row')).toHaveCount(1)
})

test('a broken account can be reset from where you notice it', async ({ desk, page, db }) => {
  expect(desk).toBeTruthy()
  save(db, [trade(1, -2000, '2026-12-17T15:00:00Z'), trade(2, 1500, '2026-12-18T15:00:00Z')])
  await page.goto('/#practice')
  const notice = page.locator('.side-panel').getByRole('alert')
  await expect(notice).toContainText('a real account would be closed') // still broken, though it won most of it back
  await notice.getByRole('button', { name: 'Reset account' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Reset account' }).click()
  await page.keyboard.press('Escape')
  await expect(start(page)).toBeVisible()
  await expect.poll(() => db.trades).toEqual([])
})

for (const [width, height] of [[390, 664], [320, 640]]) {
  test.describe(`on a ${width} by ${height} phone`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })

    test('Buy and Sell are on the first screen, and a trade works by touch', async ({ desk, market, page, db }) => {
      await desk.open()
      await expect(page.locator('.ticket-start .sell')).toBeEnabled()
      const button = await page.locator('.ticket-start .sell').boundingBox()
      const tabs = await page.locator('.tabs').boundingBox()
      expect(button.y + button.height).toBeLessThanOrEqual(tabs.y)
      expect((await page.locator('.chart').boundingBox()).height).toBeGreaterThan(200)
      await page.locator('.ticket-start .sell').tap()
      await page.clock.runFor(500)
      await desk.ticket.locator('.card-send').tap()
      await expect(desk.position).toContainText('Short 1 ES')
      await market.tick(5996)
      await desk.position.getByRole('button', { name: /^Close 1/ }).tap()
      await expect(page.getByTestId('result-pnl')).toHaveText('+$200')
      await expect.poll(() => db.trades.length).toBe(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })

    test('the backtest chart and trades fit', async ({ desk, page }) => {
      await desk.open('backtest')
      await page.getByRole('radio', { name: '1m' }).click()
      await page.getByRole('button', { name: 'Remove rule 2' }).click()
      await page.getByRole('button', { name: 'Run backtest' }).click()
      await page.getByRole('tab', { name: 'Trades' }).click()
      await expect(page.locator('.backtest-trades tbody tr').first()).toBeVisible()
      const chart = await page.locator('.backtest-chart .chart canvas').first().boundingBox()
      expect(chart.width).toBeGreaterThan(width * 0.65)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  })
}
