import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const input = (page: Page) => page.getByLabel('输入时间', { exact: true })

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/#/timestamp')
})
test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
})
test('公告换算、跨日和点击城市切换时保持时刻', async ({ page }) => {
  await button(page, '活动时间').click()
  await input(page).fill('2026-07-10 9:00 PM ET')
  await expect(page.getByRole('combobox', { name: '公告时区' })).toHaveValue('America/New_York')
  await expect(page.getByText('ET · EDT · 夏令时', { exact: true })).toBeVisible()
  const summary = page
    .locator('div')
    .filter({ has: button(page, '复制北京时间') })
    .last()
  await expect(summary).toContainText('2026-07-11')
  await expect(summary).toContainText('09:00:00')
  await expect(summary).toContainText('次日')
  await button(page, '全部 15 个时区').click()
  await expect(page.getByText('UTC+05:30', { exact: true })).toBeVisible()
  await button(page, '用作输入 · 洛杉矶 · 美西').click()
  await expect(input(page)).toHaveValue('2026-07-10 18:00:00')
  await button(page, 'Unix 秒').click()
  await expect(input(page)).toHaveValue(String(Date.UTC(2026, 6, 11, 1) / 1000))
})

test('夏令时冲突与缩写歧义不会被忽略', async ({ page }) => {
  await button(page, '活动时间').click()
  await input(page).fill('2026-07-10 9:00 PM EST')
  await expect(page.getByText(/按公告的 EST/)).toContainText('EDT')
  await page.getByRole('button', { name: /改用纽约/ }).click()
  await expect(page.getByText('2026-07-11 01:00:00.000', { exact: true })).toBeVisible()
  await input(page).fill('2026-07-10 21:00 CST')
  await expect(page.getByRole('alert')).toContainText('多种含义')
  await expect(button(page, '复制北京时间')).toHaveCount(0)
  await page.getByRole('button', { name: /中国 CST/ }).click()
  await expect(page.getByText('2026-07-10 13:00:00.000', { exact: true })).toBeVisible()
})
test('城市回拨必须选择，跳时撤销旧的时间戳和复制按钮', async ({ page }) => {
  await button(page, '活动时间').click()
  await page.getByRole('combobox', { name: '公告时区' }).selectOption('America/New_York')
  await input(page).fill('2026-11-01 01:30')
  await expect(page.getByRole('alert')).toContainText('回拨')
  await expect(button(page, '复制Unix 秒')).toHaveCount(0)
  await page.getByRole('button', { name: /第二次 · EST/ }).click()
  await expect(page.getByText('2026-11-01 06:30:00.000', { exact: true })).toBeVisible()
  await button(page, '时间差').click()
  await page.getByRole('textbox', { name: /结束时间/ }).fill('2026-11-01 02:30')
  await expect(page.getByText('3600', { exact: true })).toBeVisible()
  await input(page).fill('2026-03-08 02:30')
  await expect(page.getByRole('alert')).toContainText('不存在')
  await expect(button(page, '复制北京时间')).toHaveCount(0)
  await expect(button(page, '复制总秒数')).toHaveCount(0)
})
test('默认输入框粘贴带 UTC 偏移的活动时间', async ({ page }) => {
  await input(page).evaluate((el) => {
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => '2026-07-10T09:30:00+05:30' },
    })
    el.dispatchEvent(paste)
  })
  await expect(button(page, '活动时间')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('2026-07-10 04:00:00.000', { exact: true })).toBeVisible()
})

test('从时间戳粘贴活动时间时保留结束时刻', async ({ page }) => {
  await button(page, '时间差').click()
  const end = page.getByRole('textbox', { name: /结束时间/ })
  for (const [raw, unix] of [
    ['2026-07-10 21:00 ET', 1783731600],
    ['2026-01-10 21:00 ET', Date.UTC(2026, 0, 11, 2) / 1000],
    ['2026-07-11 06:30 +05:30', 1783731600],
    ['2026-11-01 01:30 ET', Date.UTC(2026, 10, 1, 6, 30) / 1000],
  ] as const) {
    await button(page, 'Unix 秒').click()
    await end.fill(String(unix))
    await input(page).evaluate((el, raw) => {
      const paste = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(paste, 'clipboardData', { value: { getData: () => raw } })
      el.dispatchEvent(paste)
    }, raw)
    if (raw.includes('11-01')) await page.getByRole('button', { name: /第二次 · EST/ }).click()
    await expect(page.getByText('0', { exact: true })).toBeVisible()
  }
})
