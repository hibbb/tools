import { test, expect } from '@playwright/test'
import { paths } from '../src/app/routes'

test('旧书签就地转为短链接，刷新后仍可直接打开', async ({ page }) => {
  await page.route('https://**/*', (r) => r.abort())
  for (const [id, path] of Object.entries(paths)) {
    await page.goto('/#/' + id)
    await expect(page).toHaveURL(path)
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', path)
    const response = await page.reload()
    expect(response?.headers()['content-security-policy']).toContain("connect-src 'none'")
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page).toHaveURL(path)
  }
})
test('站内导航不重载文档，前进、后退和取消离开保留正确历史', async ({ page }) => {
  let documents = 0
  page.on('request', (r) => {
    if (r.resourceType() === 'document') documents++
  })
  await page.goto('/converter?ignored=yes')
  await expect(page).toHaveURL('/converter')
  await page.locator('nav a[href="/wallet"]').click()
  await page.getByRole('button', { name: '生成测试钱包', exact: true }).click()
  const account = page.getByRole('button', { name: '复制地址', exact: true })
  await expect(account).toBeVisible()
  const dismissed = page.waitForEvent('dialog').then((d) => d.dismiss())
  await Promise.all([page.goBack(), dismissed])
  await expect(page).toHaveURL('/wallet')
  await expect(account).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await page.goBack()
  await expect(page).toHaveURL('/converter')
  await expect(page.locator('main h1')).toHaveText('Web3 类型转换')
  await page.goForward()
  await expect(page).toHaveURL('/wallet')
  await expect(page.getByText('暂无账户')).toBeVisible()
  expect(documents).toBe(1)
})
