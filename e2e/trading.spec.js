import { test, expect, NOW } from './fixtures'

test.beforeEach(async ({ desk }) => { await desk.open() })

const exits = [
  { name: 'buy, target', side: 'Buy', bar: [6005, 6021, 6004, 6018], pnl: '+$1,000', r: '+2.0R', why: 'Target hit', exit: 6020, balance: '$51,000' },
  { name: 'buy, stop', side: 'Buy', bar: [5995, 5996, 5988, 5992], pnl: '−$500', r: '−1.0R', why: 'Stopped out', exit: 5990, balance: '$49,500' },
  { name: 'sell, target', side: 'Sell', bar: [5995, 5996, 5979, 5982], pnl: '+$1,000', r: '+2.0R', why: 'Target hit', exit: 5980, balance: '$51,000' },
  { name: 'sell, stop', side: 'Sell', bar: [6005, 6012, 6004, 6008], pnl: '−$500', r: '−1.0R', why: 'Stopped out', exit: 6010, balance: '$49,500' },
]
for (const t of exits) {
  test(`market ${t.name}`, async ({ desk, market, db, page }) => {
    await desk.order({ side: t.side, stop: 10, target: 20 })
    await expect(desk.position).toContainText('In at 6,000.00')
    await expect(page.getByTestId('open-pnl')).toHaveText('$0')
    await market.bar(...t.bar)
    await expect(desk.result).toContainText(t.why)
    await expect(page.getByTestId('result-pnl')).toHaveText(t.pnl)
    await expect(desk.result).toContainText(t.r)
    await expect(page.getByRole('button', { name: 'Switch account' })).toContainText(t.balance)
    await expect.poll(() => db.trades.length).toBe(1)
    expect(db.trades[0]).toMatchObject({ entry: 6000, exit: t.exit, side: t.side === 'Buy' ? 'LONG' : 'SHORT', contracts: 1, accountId: 'default-prop', mode: 'live' })
  })
}

test('open profit follows price, and closing by hand keeps the sign of a loss', async ({ desk, market, db, page }) => {
  await desk.order({ stop: 10, target: 20, contracts: 2 })
  await market.tick(6004)
  await expect(page.getByTestId('open-pnl')).toHaveText('+$400')
  await market.tick(5997)
  await expect(page.getByTestId('open-pnl')).toHaveText('−$300')
  await desk.position.getByRole('button', { name: /Close 2 contracts at 5,997.00/ }).click()
  await expect(desk.result).toContainText('Closed by hand')
  await expect(page.getByTestId('result-pnl')).toHaveText('−$300')
  await expect(desk.result).toContainText('−0.3R')
  await expect.poll(() => db.trades[0]).toMatchObject({ pnl: -300, r: -0.3, reason: 'manual', exit: 5997 })
})

test('a low from before the order can’t stop it out', async ({ desk, market }) => {
  await market.tick(5985)
  await market.tick(6000)
  await desk.order({ stop: 10, target: 20 })
  await market.tick(6001)
  await expect(desk.position).toBeVisible()
  await market.tick(5990)
  await expect(desk.result).toContainText('Stopped out')
})

test('a gap through the stop fills where price opened', async ({ desk, market, page }) => {
  await desk.order({ stop: 10, target: 20 })
  await market.bar(5980, 5984, 5978, 5982)
  await expect(page.getByTestId('result-pnl')).toHaveText('−$1,000')
  await expect(desk.result).toContainText('out at 5,980.00')
})

test('trailing stop follows price up and locks in profit', async ({ desk, market, page, db }) => {
  await desk.order({ stop: 10, target: 100, trail: 5 })
  await market.bar(6000, 6012, 6000, 6011)
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,007.00')
  await market.bar(6011, 6012, 6008, 6009)
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,007.00')
  await market.bar(6009, 6009, 6005, 6006)
  await expect(desk.result).toContainText('Trailing stop hit')
  await expect(page.getByTestId('result-pnl')).toHaveText('+$350')
  await expect.poll(() => db.trades[0]?.r).toBe(0.7)
})

test('limit buy waits, fills at its price, then hits its target', async ({ desk, market, page }) => {
  await desk.order({ type: 'Limit', entry: 5995, stop: 10, target: 20 })
  await expect(desk.working).toContainText('Limit order, waiting.')
  await market.bar(6000, 6001, 5996, 5999)
  await expect(desk.working).toBeVisible()
  await market.bar(5999, 6000, 5994, 5996)
  await expect(desk.position).toContainText('In at 5,995.00')
  await market.bar(5996, 6016, 5996, 6015)
  await expect(page.getByTestId('result-pnl')).toHaveText('+$1,000')
})

test('limit sell above the market', async ({ desk, market }) => {
  await desk.order({ side: 'Sell', type: 'Limit', entry: 6005, stop: 10, target: 20 })
  await market.bar(6000, 6006, 5999, 6004)
  await expect(desk.position).toContainText('In at 6,005.00')
})

test('stop buy fills on the breakout, and at the open on a gap', async ({ desk, market }) => {
  await desk.order({ type: 'Stop', entry: 6005, stop: 10, target: 20 })
  await market.bar(6000, 6004, 5999, 6003)
  await expect(desk.working).toBeVisible()
  await market.bar(6008, 6009, 6007, 6008)
  await expect(desk.position).toContainText('In at 6,008.00')
})

test('stop limit needs its trigger first, then its limit', async ({ desk, market }) => {
  await desk.order({ type: 'Stop limit', trigger: 6010, entry: 6006, stop: 10, target: 20 })
  await market.bar(6000, 6008, 5999, 6007)
  await expect(desk.working).toContainText('waiting for the trigger')
  await market.bar(6007, 6011, 6007, 6010)
  await expect(desk.working).toContainText('The trigger has been hit')
  await market.bar(6010, 6010, 6005, 6007)
  await expect(desk.position).toContainText('In at 6,006.00')
})

test('cancelling a waiting order records nothing', async ({ desk, market, db }) => {
  await desk.order({ type: 'Limit', entry: 5990 })
  await desk.working.getByRole('button', { name: 'Cancel order' }).click()
  await expect(desk.page.getByRole('button', { name: 'Buy' })).toBeVisible()
  await market.bar(6000, 6000, 5980, 5985)
  await expect(desk.position).toBeHidden()
  expect(db.trades).toEqual([])
})

test('stop and target can be moved, but not past the market', async ({ desk, market, page }) => {
  await desk.order({ stop: 10, target: 20 })
  await market.tick(6008)
  await desk.position.getByRole('button', { name: 'Move stop to entry' }).click()
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,000.00')
  await desk.fill(desk.position, 'Stop loss', 6009)
  await expect(desk.position.getByRole('alert')).toHaveText('The stop has to stay below the current price.')
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,000.00')
  await desk.fill(desk.position, 'Target', 6012)
  await market.bar(6008, 6013, 6007, 6012)
  await expect(page.getByTestId('result-pnl')).toHaveText('+$600')
})

test('the ticket explains what is wrong instead of sending it', async ({ desk, page }) => {
  await page.locator('.ticket-start').getByRole('button', { name: 'Buy' }).click()
  const { ticket } = desk
  const send = ticket.locator('.card-send')
  await desk.type('Stop')
  await desk.fill(ticket, 'Stop price', 5990)
  await expect(ticket.getByRole('alert')).toHaveText('A buy stop has to be above the current price.')
  await expect(send).toBeDisabled()
  await desk.type('Market')
  await desk.fill(ticket, 'Contracts', 4)
  await expect(ticket.getByRole('alert')).toHaveText('Prop 50K can hold 3 at most.')
  await desk.fill(ticket, 'Contracts', 1)
  await ticket.getByLabel('Stop loss', { exact: true }).fill('')
  await expect(ticket.getByRole('alert')).toHaveText('Enter a stop loss.')
  await desk.fill(ticket, 'Stop loss', 10)
  await expect(send).toBeEnabled()
})

test('a live trade keeps running on other tabs', async ({ desk, market, page }) => {
  await desk.order({ stop: 10, target: 20 })
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await market.tick(6003)
  await expect(page.locator('.position-chip')).toContainText('Long 1 ES +$150')
  await market.bar(6003, 6022, 6003, 6020)
  await expect(page.locator('.toast')).toContainText('Target hit: +$1,000')
  await expect(page.locator('.position-chip')).toBeHidden()
  await expect(page.getByTestId('balance')).toHaveText('$51,000')
})

test('a live trade survives a reload and catches up on what it missed', async ({ desk, market, page, db }) => {
  await desk.order({ stop: 10, target: 20 })
  await expect(desk.position).toBeVisible()
  await page.goto('about:blank')
  for (const b of [[6000, 6003, 5999, 6002], [6002, 6002, 5988, 5989], [5989, 6030, 5989, 6029]]) {
    market.now += 60
    market.bars.push({ time: market.now, open: b[0], high: b[1], low: b[2], close: b[3], volume: 1 })
  }
  await desk.open()
  await expect(desk.result).toContainText('Stopped out')
  await expect.poll(() => db.trades.length).toBe(1)
  expect(db.trades[0]).toMatchObject({ exit: 5990, pnl: -500 })
})

test('changing symbol or timeframe leaves a live trade alone', async ({ desk, market, page, db }) => {
  await desk.order({ stop: 10, target: 20 })
  await page.getByRole('radio', { name: '1h' }).click()
  await expect(desk.position).toBeVisible()
  await page.getByRole('button', { name: 'Change symbol' }).click()
  await page.getByRole('group', { name: 'Change symbol' }).getByRole('button', { name: /^NQ / }).click()
  await expect(page.locator('.side-panel')).toContainText('You’re long 1 ES, $0')
  await expect(page.locator('.ticket-start')).toBeHidden()
  await market.bar(6000, 6021, 6000, 6020)
  await expect.poll(() => db.trades[0]).toMatchObject({ symbol: 'ES=F', exit: 6020, pnl: 1000 })
})

test('dragging the stop line on the chart moves the stop', async ({ desk, market, page }) => {
  await desk.order({ stop: 10, target: 20 })
  const box = await page.locator('.chart-canvas').boundingBox()
  // Find the line by its cursor, then pull it down.
  let y = null
  for (let at = box.y + 40; at < box.y + box.height - 60 && y == null; at += 4) {
    await page.mouse.move(box.x + 300, at)
    if ((await page.locator('.chart').getAttribute('data-cursor')) === 'ns-resize') {
      await page.mouse.down()
      await page.mouse.move(box.x + 300, at + 1)
      const [label] = await page.locator('.chart-drag').allTextContents()
      if (label?.startsWith('Stop')) y = at
      else await page.mouse.up()
    }
  }
  expect(y).not.toBeNull()
  await page.mouse.move(box.x + 300, y + 25, { steps: 4 })
  await expect(page.locator('.chart-drag')).toHaveText(/^Stop −\$[\d,.]+, 5,\d{3}\.(00|25|50|75)$/) // only prices that can trade
  await page.mouse.up()
  const moved = Number((await desk.position.getByLabel('Stop loss', { exact: true }).inputValue()).replace(',', ''))
  expect(moved).toBeLessThan(5990)
  expect((moved * 4) % 1).toBe(0)
  await market.bar(5999, 5999, moved + 0.25, 5992)
  await expect(desk.position).toBeVisible()
})

test('daily loss limit steps in, and can be overridden', async ({ desk, market, page }) => {
  await desk.order({ contracts: 2, stop: 10, target: 20 })
  await market.bar(5999, 5999, 5985, 5990)
  await expect(page.getByTestId('result-pnl')).toHaveText('−$1,000')
  await desk.result.getByRole('button', { name: 'New order' }).click()
  await expect(page.getByRole('alert')).toContainText('Daily loss limit reached')
  await expect(page.locator('.ticket-start')).toBeHidden()
  await page.getByRole('button', { name: 'Keep practising anyway' }).click()
  await expect(page.locator('.ticket-start')).toBeVisible()
})

test('grading a trade saves it', async ({ desk, market, db }) => {
  await desk.order({ stop: 10, target: 20 })
  await market.bar(6000, 6021, 6000, 6020)
  await desk.result.getByRole('radio', { name: 'A+' }).click()
  await expect(desk.result.getByRole('radio', { name: 'A+' })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => db.trades[0]?.grade).toBe('A+')
})

test('NQ and paper accounts use their own point value and size limit', async ({ desk, market, page, db }) => {
  await page.getByRole('button', { name: 'Switch account' }).click()
  await page.getByRole('button', { name: /^Paper/ }).click()
  await page.getByRole('button', { name: 'Change symbol' }).click()
  await page.getByRole('group', { name: 'Change symbol' }).getByRole('button', { name: /^NQ / }).click()
  await desk.order({ contracts: 5, stop: 40, target: 80 })
  await expect(desk.position).toContainText('In at 24,000.00')
  await market.tick(6005)
  await expect(page.getByTestId('open-pnl')).toHaveText('+$2,000')
  await market.bar(6005, 6021, 6005, 6020)
  await expect(page.getByTestId('result-pnl')).toHaveText('+$8,000')
  await expect.poll(() => db.trades[0]?.accountId).toBe('default-paper')
  await expect(page.getByRole('button', { name: 'Switch account' })).toContainText('$18,000')
})

test('no live orders while the market is shut', async ({ desk, page }) => {
  await page.clock.fastForward(3600 * 1000)
  await expect(page.locator('.side-panel')).toContainText('You can’t place live orders until prices move again')
  await expect(desk.ticket).toBeHidden()
})

test('a drawing keeps its place and times on another timeframe', async ({ desk, page, db }) => {
  await desk.open()
  await page.getByRole('radio', { name: '1m', exact: true }).click()
  const box = await page.locator('.chart-canvas').boundingBox()
  await page.getByRole('button', { name: 'Draw' }).click()
  await page.getByRole('button', { name: 'Box', exact: true }).click()
  await page.mouse.move(box.x + 420, box.y + 250)
  await page.mouse.down()
  await page.mouse.move(box.x + 601, box.y + 330, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => db.tables.user_settings?.drawings?.length).toBe(1)
  const before = db.tables.user_settings.drawings[0]

  // On bigger candles its times fall inside a bar. Feel along the chart for its outline.
  await page.getByRole('radio', { name: '15m', exact: true }).click()
  await page.waitForTimeout(400)
  const edge = await page.locator('.chart-canvas').boundingBox()
  let found = null
  for (let x = edge.width - 80; x > 40 && !found; x -= 6) {
    for (const y of [0.3, 0.4, 0.5, 0.6]) {
      await page.mouse.move(box.x + x, box.y + edge.height * y)
      if (await page.locator('.chart').getAttribute('data-cursor') === 'pointer') { found = [box.x + x, box.y + edge.height * y]; break }
    }
  }
  expect(found?.[0] - box.x).toBeGreaterThan(100)
  await page.mouse.move(...found)
  await page.mouse.down()
  await page.mouse.move(found[0], found[1] + 14, { steps: 3 })
  await page.mouse.up()
  await expect.poll(() => db.tables.user_settings.drawings[0].p1.price).not.toBe(before.p1.price)
  const after = db.tables.user_settings.drawings[0]
  expect([after.p1.time, after.p2.time]).toEqual([before.p1.time, before.p2.time])

  // Delete works on the drawing even if a field had focus, and never on another symbol's chart.
  await page.locator('.ticket-start').getByRole('button', { name: 'Buy' }).click()
  // Close enough to fit on the chart as it is, so it doesn't rescale and move the drawing.
  await desk.fill(desk.ticket, 'Stop loss', 5)
  await desk.fill(desk.ticket, 'Target', 5)
  await page.waitForTimeout(200)
  const now = [found[0], found[1] + 14]
  await desk.ticket.getByLabel('Contracts', { exact: true }).focus()
  await page.mouse.click(...now)
  await expect(page.getByRole('button', { name: 'Delete drawing' })).toBeVisible()
  await page.getByRole('button', { name: 'Change symbol' }).click()
  await page.locator('.watchlist').getByRole('button', { name: /^NQ/ }).click()
  await page.keyboard.press('Delete')
  await page.waitForTimeout(200)
  await page.getByRole('button', { name: 'Change symbol' }).click()
  await page.locator('.watchlist').getByRole('button', { name: /^ES/ }).click()
  await page.waitForTimeout(400)
  if (!await page.getByRole('button', { name: 'Delete drawing' }).isVisible()) await page.mouse.click(...now)
  await expect(page.getByRole('button', { name: 'Delete drawing' })).toBeVisible()
  await page.keyboard.press('Delete')
  await expect.poll(() => db.tables.user_settings.drawings.length).toBe(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => db.tables.user_settings.drawings.length).toBe(1)
})

test('one failed request doesn’t put two contract months on a chart', async ({ page, market }) => {
  let refused = 0
  await page.context().route(/chart\/ES.*interval=1m/, (route) => {
    if (refused >= 2) return route.fallback()
    refused++
    return route.fulfill({ status: 429, body: 'Too Many Requests' })
  })
  await page.reload()
  await expect.poll(() => refused).toBeGreaterThan(0)
  await expect.poll(async () => { await page.clock.runFor(20000); return page.locator('.ticket-start').getByRole('button', { name: 'Buy' }).isEnabled() }).toBe(true)
  await expect(page.locator('.symbol-button')).toContainText('6,000.00')
  expect(market.requests.filter((url) => /chart\/ES(%3D|=)F/.test(url))).toEqual([])
})

test('nothing new can be opened in the daily break, though prices still trickle in', async ({ desk, market, page }) => {
  await desk.order({ stop: 40, target: 60 })
  // 5:05 PM in New York. Yahoo is ten minutes behind, so it is only now showing 4:55.
  market.now = Date.parse('2026-12-22T21:55:00Z') / 1000
  market.bars.push({ time: market.now, open: 6000, high: 6004, low: 6000, close: 6004, volume: 1 })
  await page.clock.fastForward((market.now + 600 - NOW) * 1000)
  await expect(desk.position.getByRole('button', { name: /^Close 1/ })).toBeDisabled()
  await expect(page.getByTestId('open-pnl')).toHaveText('+$200')
  await expect(desk.position).toContainText('The market is closed')
})

for (const d of [1, -1]) {
  const side = d === 1 ? 'Buy' : 'Sell'
  const at = (distance) => (6000 + d * distance).toLocaleString('en-US', { minimumFractionDigits: 2 })
  const stop = (scope) => scope.getByLabel('Stop loss', { exact: true })

  test(`${side}: moving a waiting order never changes what it risks`, async ({ desk }) => {
    // Its limit is past its trigger, so it fills as the trigger trades. Only the trigger matters.
    await desk.order({ side, type: 'Stop limit', trigger: 6000 + d * 4, entry: 6000 + d * 6, stop: 10, target: 20 })
    await expect(stop(desk.working)).toHaveValue(at(-6))
    await desk.fill(desk.working, 'Limit price', 6000 + d * 8)
    await expect(stop(desk.working)).toHaveValue(at(-6))
    await desk.fill(desk.working, 'Trigger price', 6000 + d * 5)
    await expect(stop(desk.working)).toHaveValue(at(-5))
    await expect(desk.working.getByLabel('Target', { exact: true })).toHaveValue(at(25))
  })

  test(`${side}: a limit moved through the market fills there with the same risk`, async ({ desk, market, page }) => {
    await desk.order({ side, type: 'Limit', entry: 6000 - d * 10, stop: 10, target: 20 })
    await desk.fill(desk.working, 'Limit price', 6000 + d * 5)
    await expect(desk.position).toContainText('In at 6,000.00')
    await expect(stop(desk.position)).toHaveValue(at(-10))
    await expect(desk.position.getByLabel('Target', { exact: true })).toHaveValue(at(20))
    await market.bar(6000, 6000 + (d === 1 ? 1 : 11), 6000 - (d === 1 ? 11 : 1), 6000 - d * 10)
    await expect(page.getByTestId('result-pnl')).toHaveText('−$500')
  })
}

for (const { side, entry } of [{ side: 'Buy', entry: 6005 }, { side: 'Sell', entry: 5995 }]) {
  test(`${side}: a limit the market already meets says it fills now, and does`, async ({ desk, page }) => {
    await page.locator(`.ticket-start .${side.toLowerCase()}`).click()
    await desk.type('Limit')
    await desk.fill(desk.ticket, 'Limit price', entry)
    await expect(desk.ticket).toContainText('fills right away at about 6,000.00')
    await expect(desk.ticket.locator('.card-send')).toContainText('now, near 6,000.00')
    await desk.ticket.locator('.card-send').click()
    await expect(desk.position).toContainText('In at 6,000.00')
  })
}

test('moving the stop to entry keeps the keyboard on the position', async ({ desk, market, page }) => {
  await desk.order({ stop: 10, target: 20 })
  await market.tick(6005)
  await page.getByRole('button', { name: 'Move stop to entry' }).press('Enter')
  await expect(desk.position.getByLabel('Stop loss', { exact: true })).toHaveValue('6,000.00')
  await expect(desk.position).toBeFocused()
})

test('shares are capped at the price they will really fill at', async ({ desk, page }) => {
  await page.getByRole('button', { name: 'Switch account' }).click()
  await page.getByRole('button', { name: /^Paper/ }).click()
  await page.getByRole('button', { name: 'Change symbol' }).click()
  await page.locator('#symbol-search').fill('AAPL')
  await page.locator('#symbol-search').press('Enter')
  await expect(page.locator('.symbol-button')).toContainText('AAPL6,000.00')
  // $40,000 buys 6 at 6,000. A sell limit far below fills at the market, whatever price is typed.
  await page.locator('.ticket-start .sell').click()
  await desk.type('Limit')
  await desk.fill(desk.ticket, 'Limit price', 1000)
  await desk.fill(desk.ticket, 'Shares', 20)
  await expect(desk.ticket).toContainText('6 at most')
  await expect(desk.ticket.locator('.card-send')).toBeDisabled()
  await page.getByRole('button', { name: 'Discard' }).click()
  // Nor can a waiting order be moved up to where it is too big.
  await page.locator('.ticket-start .buy').click()
  await desk.type('Limit')
  await desk.fill(desk.ticket, 'Limit price', 1000)
  await desk.fill(desk.ticket, 'Shares', 20)
  await desk.send()
  await desk.fill(desk.working, 'Limit price', 6000)
  await expect(page.locator('.side-panel')).toContainText('6 shares at most at that price')
  await expect(desk.position).toBeHidden()
})
