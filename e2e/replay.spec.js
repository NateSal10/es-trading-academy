import { test, expect } from './fixtures'

const time = (page) => page.locator('.replay-time')
const jump = (page) => page.getByRole('button', { name: 'Speed and jumps' }).click()
const forward = (page) => page.getByRole('button', { name: 'Forward 1 candle' })

test.beforeEach(async ({ desk, page }) => {
  await desk.open()
  await page.getByRole('radio', { name: '1m', exact: true }).click()
  await page.getByRole('button', { name: 'Replay' }).click()
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:30 AM')
})

test('steps, jumps, plays and stops at the end', async ({ page }) => {
  await forward(page).click()
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:31 AM')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:36 AM')
  await page.keyboard.press('ArrowLeft')
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:35 AM')
  await jump(page)
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(time(page)).toHaveText('Mon, Dec 21, 6:01 PM')
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByLabel('Trading day')).toHaveValue('2026-12-21')
  await page.getByRole('button', { name: 'New York', exact: true }).click()
  await expect(time(page)).toHaveText('Mon, Dec 21, 8:00 AM')
  await page.locator('.replay-scrub').press('End')
  await expect(time(page)).toHaveText('End of data')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled()
  await page.locator('.replay-scrub').press('ArrowLeft')
  await page.evaluate(() => document.activeElement.blur())
  await page.keyboard.press(' ')
  await page.clock.fastForward(1000)
  await page.clock.fastForward(1000)
  await expect(time(page)).toHaveText('End of data')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

test('trades fill on every candle passed over, and are saved as replay', async ({ desk, page, db }) => {
  await desk.order({ stop: 2, target: 200 })
  await expect(desk.position).toBeVisible()
  await expect(page.locator('.replay')).toBeVisible()
  await jump(page)
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(desk.result).toContainText('Stopped out')
  await expect(time(page)).not.toHaveText('Mon, Dec 21, 6:01 PM')
  await expect.poll(() => db.trades[0]).toMatchObject({ mode: 'replay', r: -1, pnl: -100 })
})

test('protects an open replay trade', async ({ desk, page, db }) => {
  await desk.order({ stop: 50, target: 90 })
  await page.getByRole('button', { name: 'Back 1 candle' }).click()
  await expect(page.locator('.toast').last()).toContainText('You can’t go back while an order is on.')
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:30 AM')
  await page.getByRole('radio', { name: '5m', exact: true }).click()
  await expect(page.locator('.toast').last()).toContainText('before changing timeframe')
  await expect(page.getByRole('radio', { name: '1m', exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: 'Leave replay' }).click()
  const dialog = page.getByRole('dialog', { name: 'Leave replay?' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(desk.position).toBeVisible()
  await page.getByRole('button', { name: 'Leave replay' }).click()
  await dialog.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page.locator('.replay')).toBeHidden()
  await expect(desk.position).toBeHidden()
  expect(db.trades).toEqual([])
})

test('a bigger timeframe never shows candles that haven’t finished', async ({ page }) => {
  for (let i = 0; i < 7; i++) await forward(page).click() // clock is now 9:37
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:37 AM')
  await page.getByRole('radio', { name: '15m', exact: true }).click()
  // The 9:30 candle has 8 minutes to go, so the last one shown is 9:15, and it closed on the half hour.
  await expect(page.locator('.chart-readout')).toContainText('9:15')
  await page.getByRole('radio', { name: '1m', exact: true }).click()
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:37 AM') // looking costs nothing
})

test('live prices don’t touch a replay trade', async ({ desk, market, page }) => {
  await desk.order({ stop: 50, target: 90 })
  await market.pass(1).catch(() => {})
  await page.clock.fastForward(60000)
  await expect(desk.position).toBeVisible()
  await expect(time(page)).toHaveText('Mon, Dec 21, 9:30 AM')
})

test('the newest candle is left out, because it may not have finished', async ({ page }) => {
  await page.locator('.replay-scrub').press('End')
  await expect(time(page)).toHaveText('End of data')
  await expect(page.locator('.chart-readout')).toContainText('10:29')
  await page.getByRole('radio', { name: '15m', exact: true }).click()
  await expect(page.locator('.chart-readout')).toContainText('10:15')
})

test('switching to a timeframe looked at hours ago waits for its new candles', async ({ market, page }) => {
  await page.getByRole('button', { name: 'Leave replay' }).click()
  await page.getByRole('radio', { name: '15m', exact: true }).click()
  await expect(page.locator('.chart-readout')).toContainText('10:30')
  await page.getByRole('radio', { name: '1m', exact: true }).click()
  for (let i = 1; i <= 90; i++) market.bars.push({ time: market.now + i * 60, open: 6000 + i, high: 6001 + i, low: 6000 + i, close: 6001 + i, volume: 100 })
  market.now += 90 * 60
  await page.clock.fastForward(90 * 60000)
  await expect(page.locator('.symbol-button')).toContainText('6,091.00')
  await page.getByRole('button', { name: 'Replay' }).click()
  await page.locator('.replay-scrub').press('End')
  await page.getByRole('radio', { name: '15m', exact: true }).click()
  // Up to noon on 1-minute candles, so the last whole quarter hour starts at 11:45.
  await expect(page.locator('.chart-readout')).toContainText('11:45')
  await expect(page.locator('.chart-readout')).toContainText('C 6,090.00')
})
