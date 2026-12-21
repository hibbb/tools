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
  expect(routes.length).toBeGreaterThan(10)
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
  const address = await accounts.last().locator('code').innerText()
  await context.setOffline(true)
  await page.getByRole('button', { name: '中文' }).click()
  await expect(page.getByRole('heading', { name: /派生账户/ })).toBeVisible()
  await expect(accounts.last().locator('code')).toHaveText(address)
  await expect(page.getByText("m/44'/60'/0'/0/1", { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(accounts.last().locator('code')).toHaveText(address)
})
