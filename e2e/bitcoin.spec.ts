import { expect, test } from '@playwright/test'

test('Bitcoin addresses, offline derivation and network isolation', async ({ page, context }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto('/#/ethereum-wallet')
  await button('Bitcoin').click()
  expect(requests.some((url) => url.includes('bitcoin.worker'))).toBe(false)
  const response = page.waitForResponse((r) => r.url().includes('bitcoin.worker'))
  await button('生成测试钱包').click()
  expect((await response).headers()['content-security-policy']).toContain("connect-src 'none'")
  const rows = page.locator('[data-btc=true]')
  await expect(rows).toHaveCount(4)
  const addresses = rows.locator('code')
  const initial = await addresses.allTextContents()
  expect(initial.map((a, i) => a.startsWith(['1', '3', 'bc1q', 'bc1p'][i]!))).toEqual([
    true,
    true,
    true,
    true,
  ])
  await expect(rows.nth(2)).toHaveAttribute('data-selected', 'true')
  await rows.last().locator('button').first().click()
  await expect(page.getByText('输出公钥', { exact: true })).toBeVisible()
  await button('Switch to English').click()
  await expect(page.locator('main')).not.toContainText(/[一-龥]/)
  for (const width of [320, 360, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await button('切换到中文').click()
  expect(requests.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(true)
  const total = requests.length
  await context.setOffline(true)
  await page.getByLabel('地址组数', { exact: true }).fill('2')
  await expect(rows).toHaveCount(0)
  await button('重新派生').click()
  await expect(rows).toHaveCount(8)
  expect((await addresses.allTextContents()).slice(0, 4)).toEqual(initial)
  expect(requests.length).toBe(total)
  await context.setOffline(false)
  page.once('dialog', (dialog) => dialog.dismiss())
  await button('Testnet').click()
  await expect(rows).toHaveCount(8)
  page.once('dialog', (dialog) => dialog.accept())
  await button('Testnet').click()
  await expect(rows).toHaveCount(0)
  await button('Bitcoin').click()
  await expect(button('Testnet')).toHaveAttribute('aria-pressed', 'true')
  await button('24 词').click()
  await button('生成测试钱包').click()
  await expect(rows).toHaveCount(4)
  expect((await addresses.allTextContents()).map((a) => a.slice(0, 4))).toEqual([
    expect.stringMatching(/^[mn]/),
    expect.stringMatching(/^2/),
    'tb1q',
    'tb1p',
  ])
  page.once('dialog', (dialog) => dialog.accept())
  await button('Ethereum').click()
  await expect(rows).toHaveCount(0)
  await button('生成测试钱包').click()
  await expect(button('复制地址')).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['tools:language'])
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0)
})

test('Bitcoin public vector reveals are scoped to one selection', async ({ page }) => {
  // Only this test worker uses the BIP-39 zero-entropy public fixture.
  await page.route('**/bitcoin.worker-*.js', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body:
        'Object.defineProperty(crypto,"getRandomValues",{value:a=>a.fill(0)});\n' +
        (await response.text()),
    })
  })
  await page.goto('/#/ethereum-wallet')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Bitcoin').click()
  await button('生成测试钱包').click()
  const rows = page.locator('[data-btc=true]')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(2).locator('code')).toHaveText('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu')
  await rows.nth(2).locator('button').first().click()
  await button('查看WIF').click()
  await expect(button('隐藏WIF')).toBeVisible()
  await rows.last().locator('button').first().click()
  await expect(button('隐藏WIF')).toHaveCount(0)
  await button('查看私钥 Hex').click()
  await expect(button('隐藏私钥 Hex')).toBeVisible()
  await button('查看助记词').click()
  await expect(button('隐藏助记词')).toBeVisible()
  await expect(button('隐藏私钥 Hex')).toHaveCount(0)
  await page.getByRole('button', { name: /生成过程与密钥/ }).click()
  await expect(button('隐藏助记词')).toHaveCount(0)
})

test('Bitcoin fails closed without secure randomness', async ({ page }) => {
  await page.route('**/bitcoin.worker-*.js', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body:
        'Object.defineProperty(crypto,"getRandomValues",{value:undefined});\n' +
        (await response.text()),
    })
  })
  await page.goto('/#/ethereum-wallet')
  await page.getByRole('button', { name: 'Bitcoin', exact: true }).click()
  await page.getByRole('button', { name: '生成测试钱包' }).click()
  await expect(page.getByRole('alert')).toContainText('钱包计算失败')
  await expect(page.locator('[data-btc=true]')).toHaveCount(0)
})

test('cancel pending Bitcoin generation and ignore late worker replies', async ({ page }) => {
  await page.addInitScript(() => {
    class DelayedWorker {
      onmessage?: (event: { data: unknown }) => void
      terminate() {}
      postMessage({ id }: { id: number }) {
        window.addEventListener('late', () => this.onmessage?.({ data: { type: 'error', id } }))
      }
    }
    Object.defineProperty(window, 'Worker', { value: DelayedWorker })
  })
  await page.goto('/#/ethereum-wallet')
  await page.getByRole('button', { name: 'Bitcoin', exact: true }).click()
  await page.getByRole('button', { name: '生成测试钱包' }).click()
  await page.getByRole('button', { name: '取消计算' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('late')))
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('暂无账户')).toBeVisible()
})
