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

  test('sessions are shaded, even for someone whose saved settings say off, until they turn one off', async ({ desk, db, page }) => {
    save(db, [])
    const saved = db.tables.user_settings
    saved.sessions = { asia: false, london: false, ny: false, asiaHL: false, londonHL: false, nyHL: false, killZones: false }
    saved.indicators.__workspace.rules = { symbol: 'ES=F' } // from the old backtest page
    await desk.open()
    const shown = async () => {
      await page.getByRole('button', { name: 'Indicators' }).click()
      await page.getByRole('button', { name: /^Sessions/ }).click()
      return Promise.all(['Asia', 'London', 'New York'].map((name) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) }).isChecked()))
    }
    expect(await shown()).toEqual([true, true, true])
    await page.getByRole('checkbox', { name: /^London/ }).uncheck()
    await page.clock.fastForward(1500)
    await expect.poll(() => db.tables.user_settings.sessions).toMatchObject({ asia: true, london: false, ny: true })
    expect(db.workspace.rules).toEqual({ symbol: 'ES=F' })
    await page.evaluate(() => localStorage.removeItem('es-academy-v2'))
    await page.reload()
    expect(await shown()).toEqual([true, false, true])
  })
})

test.describe('signed out', () => {
  test.use({ signedIn: false })
  const auth = (page) => page.locator('.auth')
  const toSignIn = (page) => page.locator('.auth-links').getByRole('button', { name: 'Sign in' }).click()

  test('someone new is told what this is and can join', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Practice trading futures without risking money')
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await expect(page.locator('.auth-tour img')).toHaveJSProperty('complete', true)
    expect(await page.locator('.auth-tour img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0)
    await expect(page.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', '/terms.html')
    db.auth.signup = { json: session() } // a project that doesn't ask people to confirm their address
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('short')
    await page.getByRole('button', { name: 'Create account' }).click()
    expect(await page.getByLabel('Password', { exact: true }).evaluate((i) => i.validity.tooShort)).toBe(true)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
    await expect.poll(() => db.workspace?.accounts.length).toBe(2)
  })

  test('sign in, with a clear message when it fails', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    await toSignIn(page)
    db.auth.token = { status: 400, json: { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('wrong')
    const go = page.getByRole('button', { name: 'Sign in', exact: true })
    await go.click()
    await expect(page.getByRole('alert')).toHaveText('That email and password don’t match.')
    db.auth.token = { status: 504, json: { msg: 'Processing this request timed out' } }
    await go.click()
    await expect(auth(page).getByRole('alert')).toContainText('The sign-in service is having trouble (error 504)')
    db.auth.token = { json: session() }
    await go.click()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
  })

  test('sign up with the code from the email', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    let resent = 0
    const sent = []
    db.auth.signup = { json: { ...USER, identities: [] } }
    db.auth.resend = () => { resent++; return { json: {} } }
    db.auth.verify = (request) => {
      sent.push(request.postDataJSON())
      return sent.at(-1).token === '482913' ? { json: session() } : { status: 403, json: { code: 'otp_expired', error_code: 'otp_expired', msg: 'Token has expired or is invalid' } }
    }
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(auth(page).getByRole('status')).toContainText('We’ve sent a code to trader@example.com')
    const again = page.getByRole('button', { name: /^Send a new code/ })
    await expect(again).toBeDisabled()
    await page.clock.runFor(62000)
    await again.click()
    await expect.poll(() => resent).toBe(1)
    await expect(again).toBeDisabled()

    // Changing your mind about the address goes back to the form, and stays there after a reload.
    await page.getByRole('button', { name: 'Use a different email' }).click()
    await expect(page.getByLabel('Email')).toHaveValue(USER.email)
    await page.reload()
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Create account' }).click()

    // Leaving for the email app can make this page start again.
    await expect(page.getByLabel('Code')).toBeVisible()
    await page.reload()
    await expect(auth(page).getByRole('status')).toContainText('We’ve sent a code to trader@example.com')
    const finish = page.getByRole('button', { name: 'Finish signing up' })
    await page.getByLabel('Code').fill('4829')
    await finish.click()
    expect(sent).toEqual([]) // too short to be worth asking
    await page.getByLabel('Code').fill('111111')
    await finish.click()
    await expect(auth(page).getByRole('alert')).toContainText('That code isn’t right')
    await page.getByLabel('Code').fill(' 482 913 ')
    await expect(page.getByLabel('Code')).toHaveValue('482913')
    await finish.click()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
    expect(sent.at(-1)).toMatchObject({ email: USER.email, token: '482913', type: 'email' })
    expect(await page.evaluate(() => localStorage.getItem('tradeforge-waiting'))).toBeNull()
  })

  test('a forgotten password takes a code, then a new password', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    let asked = null
    db.auth.recover = { json: {} }
    db.auth.verify = (request) => { asked = request.postDataJSON(); return { json: session() } }
    await toSignIn(page)
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await page.getByLabel('Email').fill(USER.email)
    await page.getByRole('button', { name: 'Send code' }).click()
    await expect(auth(page).getByRole('status')).toContainText('a code is on its way')
    await page.getByLabel('Code').focus()
    await page.keyboard.type('482913')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'New password' })).toBeFocused()
    expect(asked).toMatchObject({ email: USER.email, token: '482913', type: 'recovery' })
    await page.getByRole('textbox', { name: 'New password' }).fill('brand-new-one')
    await page.getByRole('button', { name: 'Save password' }).click()
    await expect(balance(page)).toBeVisible()
  })

  test('signing up works by keyboard alone', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    db.auth.signup = { json: { ...USER, identities: [] } }
    await page.getByLabel('Email').focus()
    await page.keyboard.type(USER.email)
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
    await page.keyboard.type('longenough')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Show password' })).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeFocused()
  })

  test('an unconfirmed address can type its code in later', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    await toSignIn(page)
    db.auth.token = { status: 400, json: { code: 'email_not_confirmed', error_code: 'email_not_confirmed', msg: 'Email not confirmed' } }
    let resent = 0
    db.auth.resend = () => { resent++; return { json: {} } }
    db.auth.verify = { json: session() }
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(auth(page).getByRole('alert')).toContainText('Confirm your email first')
    await page.getByRole('button', { name: 'Enter the code' }).click()
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Send a new code' }).click()
    await expect.poll(() => resent).toBe(1)
    await page.getByLabel('Code').fill('482913')
    await page.getByRole('button', { name: 'Finish signing up' }).click()
    await expect(page.getByTestId('balance')).toHaveText('$50,000')
  })

  test('says so when no more email can be sent', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    db.auth.signup = { status: 429, json: { code: 'over_email_send_rate_limit', error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } }
    await page.getByLabel('Email').fill(USER.email)
    await page.getByLabel('Password', { exact: true }).fill('longenough')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(auth(page).getByRole('alert')).toContainText('Continue with Google instead')
  })

  test.describe('inside TikTok', () => {
    test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 musical_ly_37.2.0 BytedanceWebview/d8a21c6', viewport: { width: 360, height: 560 }, permissions: ['clipboard-read', 'clipboard-write'] })
    test('Google isn’t offered, and email still works', async ({ desk, db, page }) => {
      await desk.open('dashboard')
      await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0)
      await expect(page.getByText('Google sign-in doesn’t work inside TikTok')).toBeVisible()
      await page.getByRole('button', { name: 'Copy link' }).click()
      await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(page.url()).origin)
      db.auth.signup = { json: { ...USER, identities: [] } }
      db.auth.verify = { json: session() }
      await page.getByLabel('Email').fill(USER.email)
      await page.getByLabel('Password', { exact: true }).fill('longenough')
      const create = page.getByRole('button', { name: 'Create account' })
      await create.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight / 2)) // where the keyboard leaves it
      await create.click()
      await expect(page.getByRole('heading', { name: 'Check your email' })).toBeInViewport({ ratio: 1 })
      await expect(page.getByLabel('Code')).toBeInViewport({ ratio: 1 })
      await expect(page.getByLabel('Code')).toHaveAttribute('autocomplete', 'one-time-code')
      await page.getByLabel('Code').fill('482913')
      await page.getByRole('button', { name: 'Finish signing up' }).click()
      await expect(page.getByTestId('balance')).toHaveText('$50,000')
    })
  })

  test('terms, privacy and a missing page can be read by anyone', async ({ page }) => {
    for (const [path, heading] of [['terms', 'Terms of use'], ['privacy', 'Privacy policy'], ['404', 'There’s nothing here']]) {
      await page.goto(`/${path}.html`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
      expect(await page.content()).not.toContain('<!--contact-->')
    }
    await page.getByRole('link', { name: 'Go to ShadowWick' }).click()
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  })

  test('a reset link asks for a new password before anything else', async ({ desk, page }) => {
    const s = session()
    await page.goto(`/#access_token=${s.access_token}&refresh_token=r&expires_in=2592000&expires_at=${s.expires_at}&token_type=bearer&type=recovery`)
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
    await page.getByRole('textbox', { name: 'New password' }).fill('brand-new-one')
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
  await page.keyboard.type('dash')
  await page.keyboard.press('Enter')
  await expect(balance(page)).toBeVisible()
})

test('without a price feed, futures say they are simulated', async ({ desk, market, page }) => {
  market.mode = 'down'
  await desk.open()
  await expect(page.locator('.toolbar, .desk')).toContainText([/[Ss]imulated/])
})

test('an old link to the backtest page opens the dashboard', async ({ desk, page }) => {
  await desk.open('backtest')
  await expect(balance(page)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(['Dashboard', 'Practice'])
})

for (const width of [360, 768, 1024]) {
  test(`nothing scrolls sideways at ${width}px`, async ({ desk, db, page }) => {
    await page.setViewportSize({ width, height: 800 })
    save(db, Array.from({ length: 14 }, (_, i) => trade(i, i % 3 ? 400 : -300, `2026-12-${String(1 + i).padStart(2, '0')}T15:00:00Z`)))
    for (const tab of ['dashboard', 'practice']) {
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
  for (const tab of ['dashboard', 'practice']) {
    await desk.open(tab)
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), tab).toBeLessThanOrEqual(390)
  }
  await desk.open()
  await desk.order({ contracts: 2 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'with a position on').toBeLessThanOrEqual(390)
})

test.describe('your profile', () => {
  const open = async (page, row) => {
    await menu(page).click()
    await page.getByRole('button', { name: 'Your profile' }).click()
    const dialog = page.getByRole('dialog', { name: 'Your profile' })
    await dialog.getByRole('button', { name: row }).click()
    return dialog
  }

  test('changing the password needs the current one', async ({ desk, db, page }) => {
    await desk.open('dashboard')
    const dialog = await open(page, 'Change password')
    const changes = []
    db.auth.user = (request) => { if (request.method() === 'PUT') changes.push(request.postDataJSON().password); return { json: USER } }
    db.auth.token = { status: 400, json: { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }
    await dialog.getByLabel('Current password').fill('not-this-one')
    await dialog.getByLabel('New password').fill('brand-new-one')
    await dialog.getByRole('button', { name: 'Save password' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('That isn’t your current password.')
    expect(changes).toEqual([])
    db.auth.token = { json: session() }
    await dialog.getByRole('button', { name: 'Save password' }).click()
    await expect(page.getByText('Password changed. Any other devices have been signed out.')).toBeVisible()
    expect(changes).toEqual(['brand-new-one'])
    await expect(dialog.getByLabel('Current password')).toHaveValue('')
  })

  test('everything can be downloaded', async ({ desk, db, page }) => {
    save(db, [trade(1, 1000, '2026-12-17T15:00:00Z')])
    await desk.open('dashboard')
    await expect(page.getByTestId('balance')).toHaveText('$51,000')
    const dialog = await open(page, 'Download your data')
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()])
    expect(file.suggestedFilename()).toBe('shadowwick-2026-12-22.json')
    const chunks = []
    for await (const chunk of await file.createReadStream()) chunks.push(chunk)
    const data = JSON.parse(Buffer.concat(chunks))
    expect(data).toMatchObject({ email: USER.email, signIn: { joined: USER.created_at }, trades: [{ id: 't1', pnl: 1000 }] })
    expect(data.accounts).toHaveLength(2)
  })

  test('deleting the account takes everything with it, here and in the cloud', async ({ desk, db, page }) => {
    save(db, [trade(1, 1000, '2026-12-17T15:00:00Z')])
    await desk.open('dashboard')
    await expect(page.getByTestId('balance')).toHaveText('$51,000')
    const dialog = await open(page, 'Delete your account')
    const go = dialog.getByRole('button', { name: 'Delete everything' })
    await expect(dialog).toContainText('1 trade')
    await expect(go).toBeDisabled()
    await dialog.getByLabel(/^Type/).fill('someone@else.com')
    await expect(go).toBeDisabled()

    // If the server can't do it, nothing is lost and it says so.
    db.functions = []
    await dialog.getByLabel(/^Type/).fill(USER.email)
    await go.click()
    await expect(dialog.getByRole('alert')).toContainText('nothing has changed')
    expect(db.trades).toHaveLength(1)

    db.functions = ['delete_my_account']
    await go.click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByText('Your account and everything in it has been deleted.')).toBeVisible()
    await page.clock.fastForward(20000)
    expect(db.tables).toEqual({ user_settings: null, accounts: null, paper_accounts: null })
    const left = await page.evaluate(() => JSON.stringify({ ...localStorage }))
    expect(left).not.toContain('t1')
    expect(left).not.toContain('trader@example.com')
    expect(left).not.toContain('11111111-1111')
  })
})
