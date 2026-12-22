import { test, expect } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test('English by default, preserves converter data and remembers the language', async ({
  page,
}) => {
  await page.goto('/#/type-converter')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Web3 type converter · Tools')
  await page.getByLabel('Input', { exact: true }).fill('0xe59cb0e59d80')
  await expect(page.getByLabel('Result', { exact: true })).toHaveValue('地址')
  const toggle = page.getByRole('button', { name: '切换到中文' })
  await expect(toggle).toHaveAttribute('title', '切换到中文')
  await expect(toggle).toHaveText('')
  await toggle.click()
  await expect(page.getByRole('button', { name: 'Switch to English' })).toHaveAttribute(
    'title',
    'Switch to English',
  )
  await expect(page.getByLabel('输入', { exact: true })).toHaveValue('0xe59cb0e59d80')
  await expect(page.getByLabel('结果', { exact: true })).toHaveValue('地址')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await page.getByLabel('输入', { exact: true }).fill('0xf')
  await expect(page.getByRole('alert')).toHaveText(/[一-龥]/)
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('alert')).toHaveText(/^[^一-龥]+$/)
  await expect(page.getByLabel('Input', { exact: true })).toHaveValue('0xf')
})

test('English tool pages and help fit a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('https://**/*', (r) => r.abort())
  await page.goto('/#/type-converter')
  const toggle = page.getByRole('button', { name: '切换到中文' })
  await expect(toggle).toBeVisible()
  expect(await toggle.boundingBox()).toMatchObject({ width: 32, height: 32 })
  await toggle.click()
  await page.getByRole('button', { name: 'Switch to English' }).click()
  const routes = await page
    .locator('nav a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!))
  expect(routes).toHaveLength(11)
  for (const route of routes) {
    await page.goto('/' + route)
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', route)
    await expect(page.locator('main h1')).toBeVisible()
    await expect.soft(page.locator('main'), route).not.toContainText(/[一-龥]/, { timeout: 200 })
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth), route)
      .toBeLessThanOrEqual(360)
  }
})

test('switching languages preserves the selected test account offline', async ({
  page,
  context,
}) => {
  await page.goto('/#/ethereum-wallet')
  await page.getByLabel('Accounts', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Generate test wallet', exact: true }).click()
  const accounts = page.getByRole('button', { name: /^#\d+ 0x/ })
  await expect(accounts).toHaveCount(2)
  await accounts.last().click()
  await expect(page.getByText('Starting path').locator('code')).toHaveText("m/44'/60'/0'/0/0")
  const address = await accounts.last().locator('code').innerText()
  await context.setOffline(true)
  await page.getByRole('button', { name: '中文' }).click()
  await expect(page.getByRole('heading', { name: /派生账户/ })).toBeVisible()
  await expect(page.getByText('起始路径').locator('code')).toHaveText("m/44'/60'/0'/0/0")
  await expect(accounts.last().locator('code')).toHaveText(address)
  await expect(page.getByText("m/44'/60'/0'/0/1", { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(accounts.last().locator('code')).toHaveText(address)
})

test('English time zone choices and fixed offsets', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#/timestamp')
  await page.getByRole('button', { name: 'Event time', exact: true }).click()
  const input = page.getByLabel('Time input', { exact: true })
  for (const [code, count] of [
    ['CST', 3],
    ['IST', 3],
    ['BST', 2],
    ['GST', 2],
  ] as const) {
    await input.fill('2026-07-10 21:00 ' + code)
    const choices = page.locator('main button').filter({ hasText: /Time.*UTC[+−-]/ })
    await expect(choices).toHaveCount(count)
    await expect(page.locator('main')).not.toContainText(/[一-龥]/)
    await choices.first().click()
    await expect(page.getByRole('button', { name: 'Copy Beijing time' })).toBeVisible()
    await expect(page.locator('main')).not.toContainText(/[一-龥]/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  }
})

test('navigation groups and byte counts', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 })
  await page.goto('/#/type-converter')
  await page.getByLabel('Input', { exact: true }).fill('0x41')
  await expect(page.getByText('1 byte', { exact: true })).toBeVisible()
  await expect(page.locator('nav .nav-title')).toHaveText([
    'On-chain data',
    'Wallets & accounts',
    'Conversions',
    'Transactions',
  ])
  const abi = page.locator('nav a[href="#/abi"]')
  await expect(abi).toHaveText('ABI codec')
  await expect(abi.locator('xpath=preceding-sibling::div[1]')).toHaveText('Conversions')
  await abi.click()
  await expect(page.locator('main h1')).toHaveText('ABI encoder / decoder')
})

test('English counts, UTC copy label and transaction fee warnings', async ({ page }) => {
  await page.goto('/#/hash')
  await page.locator('main textarea').fill('A')
  await expect(page.getByText('1 byte', { exact: true })).toBeVisible()
  await page.goto('/#/timestamp')
  await expect(page.getByRole('button', { name: 'Copy UTC time', exact: true })).toBeVisible()
  for (const route of ['weth', 'ens-upgrade']) {
    await page.goto('/#/' + route)
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#/' + route)
    await page.getByRole('button', { name: 'Help' }).click()
    await expect(page.getByRole('dialog')).toContainText(
      'estimated maximum network fee exceeds 0.01 ETH',
    )
    await page.keyboard.press('Escape')
  }
})

test('active English navigation stays on one line at tablet widths', async ({ page }) => {
  await page.route('https://**/*', (r) => r.abort())
  await page.goto('/#/type-converter')
  const links = page.locator('nav a')
  const routes = await links.evaluateAll((items) => items.map((link) => link.getAttribute('href')!))
  for (const route of routes) {
    await page.goto('/' + route)
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', route)
    await expect(page.locator('main h1')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [768, 1024]) {
      await page.setViewportSize({ width, height: 850 })
      expect(
        await links.evaluateAll((items) =>
          items.filter((item) => item.clientHeight > 44).map((item) => item.textContent),
        ),
        route,
      ).toEqual([])
    }
  }
})

test('version tooltip shows the deployed build in both languages', async ({ page }) => {
  await page.goto('/#/type-converter')
  const info = page.getByRole('button', { name: 'Version information' })
  const tip = page.getByRole('tooltip')
  await info.hover()
  await expect(tip).toContainText(/Tools v\d+\.\d+\.\d+Deployment build.*\d\d:\d\d/)
  await info.focus()
  await page.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 700 })
  await page.getByRole('button', { name: '切换到中文' }).click()
  await page.getByRole('button', { name: '版本信息' }).click()
  await expect(tip).toContainText('部署构建时间')
  await expect(tip).toBeInViewport({ ratio: 1 })
})
