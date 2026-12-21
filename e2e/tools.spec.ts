import { test, expect, type Page } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const widthOK = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('钱包在本地生成，修改配置后无旧输出，切换账户时隐藏密钥', async ({ page, context }) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.name))
  await page.goto('/#/ethereum-wallet')
  await expect(page.getByText('暂无账户')).toBeVisible()
  await page.getByLabel('生成数量', { exact: true }).fill('2')
  await button(page, '生成测试钱包').click()
  const copy = button(page, '复制地址')
  await expect(copy).toHaveCount(2)
  const addresses = page.getByRole('button', { name: /^#\d+ 0x/ })
  await expect(addresses).toHaveCount(2)
  const first = await addresses.first().locator('code').innerText()
  expect(first).toMatch(/0x[a-fA-F0-9]{40}/)
  await addresses.first().click()
  await button(page, '查看私钥').click()
  await expect(button(page, '隐藏私钥')).toBeVisible()
  await addresses.last().click()
  await expect(button(page, '隐藏私钥')).toHaveCount(0)
  await expect(page.getByText("m/44'/60'/0'/0/1", { exact: true })).toBeVisible()
  expect(requests.every((url) => new URL(url).origin === 'http://127.0.0.1:4173')).toBeTruthy()
  const requestCount = requests.length
  await context.setOffline(true)
  await page.getByLabel('起始索引', { exact: true }).fill('2147483647')
  await expect(copy).toHaveCount(0)
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('起始索引', { exact: true }).fill('1')
  await button(page, '重新派生').click()
  await expect(copy).toHaveCount(2)
  expect(await addresses.first().locator('code').innerText()).not.toBe(first)
  await page.getByLabel('起始索引', { exact: true }).fill('0')
  await button(page, '重新派生').click()
  await expect(addresses.first().locator('code')).toHaveText(first)
  expect(requests).toHaveLength(requestCount)
  expect(await page.evaluate(() => [{ ...localStorage }, sessionStorage.length])).toEqual([
    { 'tools:language': 'zh-CN' },
    0,
  ])
  expect(errors).toEqual([])
  await context.setOffline(false)
  await page.setViewportSize({ width: 360, height: 780 })
  expect(await widthOK(page)).toBe(true)
  await button(page, '查看助记词').click()
  await expect(page.locator('ol ol li')).toHaveCount(12)
  expect(await widthOK(page)).toBe(true)
  await button(page, '隐藏助记词').click()
  await button(page, '工具导航').click()
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.dismiss()),
    page.getByRole('link', { name: 'Web3 类型转换' }).click(),
  ])
  await expect(page).toHaveURL(/ethereum-wallet$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ethereum 测试钱包')
  page.once('dialog', (dialog) => dialog.accept())
  await button(page, '清空').click()
  await expect(page.getByText('暂无账户')).toBeVisible()
})

test('24 词和 20 个账户，清空后不能恢复秘密', async ({ page }) => {
  await page.goto('/#/ethereum-wallet')
  await button(page, '24 词').click()
  await button(page, '调整路径').click()
  await page.getByLabel('账户号', { exact: true }).fill('1')
  await page.getByLabel('分支', { exact: true }).selectOption('1')
  await page.getByLabel('生成数量', { exact: true }).fill('20')
  await button(page, '生成测试钱包').click()
  await expect(button(page, '复制地址')).toHaveCount(20)
  await page.getByRole('button', { name: /^#19 / }).click()
  await expect(page.getByText("m/44'/60'/1'/1/19", { exact: true })).toBeVisible()
  await button(page, '查看助记词').click()
  await expect(page.locator('ol ol li')).toHaveCount(24)
  await button(page, '隐藏助记词').click()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('link', { name: 'Web3 类型转换' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Web3 类型转换')
  await page.goBack()
  await expect(page.getByText('暂无账户')).toBeVisible()
  await expect(button(page, '查看助记词')).toHaveCount(0)
})

test('来源和目标类型的箭头位于各自下拉框右侧内部', async ({ page }) => {
  await page.goto('/#/type-converter')
  for (const width of [1360, 360]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ['来源类型', '目标类型']) {
      const select = page.getByRole('combobox', { name })
      await select.focus()
      const box = (await select.boundingBox())!
      const arrow = (await select.locator('+ svg').boundingBox())!
      expect(arrow.x).toBeGreaterThan(box.x + box.width / 2)
      expect(arrow.x + arrow.width).toBeLessThan(box.x + box.width)
      expect(arrow.y + arrow.height / 2).toBeCloseTo(box.y + box.height / 2, 0)
    }
  }
})

test('转换器只加载必要资源，精确转换并处理无效输入', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto('/#/type-converter')
  const input = page.getByLabel('输入', { exact: true })
  const output = page.getByLabel('结果', { exact: true })
  await input.fill('0xe4bda0e5a5bd')
  await expect(output).toHaveValue('你好')
  await button(page, '交换类型和结果').click()
  await expect(output).toHaveValue('0xe4bda0e5a5bd')
  await button(page, '交换类型和结果').click()
  await input.fill('0xff')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(output).toHaveValue('')
  await expect(button(page, '复制结果')).toHaveCount(0)
  await input.fill('0x20000000000001')
  await page.getByLabel('目标类型').selectOption('decimal')
  await expect(output).toHaveValue('9007199254740993')
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await button(page, '复制结果').click()
  await expect(page.getByRole('status')).toContainText('复制失败')
  await button(page, '清空').click()
  await expect(input).toHaveValue('')
  await page.getByLabel('来源类型').selectOption('decimal')
  await page.getByLabel('目标类型').selectOption('uint256')
  await input.fill('42')
  await expect(output).toHaveValue('0x' + '00'.repeat(31) + '2a')
  await page.setViewportSize({ width: 360, height: 740 })
  expect(await widthOK(page)).toBe(true)
  expect(requests.some((r) => r.toLowerCase().includes('wallet'))).toBe(false)
})

test('取消重新生成保留当前选择，揭示的信息 30 秒后自动收起', async ({ page }) => {
  await page.clock.install()
  await page.goto('/#/ethereum-wallet')
  await button(page, '增加生成数量').click()
  await button(page, '生成测试钱包').click()
  const second = page.getByRole('button', { name: /^#1 / })
  await second.click()
  await Promise.all([
    page.waitForEvent('dialog').then((dialog) => dialog.dismiss()),
    button(page, '重新生成').click(),
  ])
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await button(page, '查看随机熵').click()
  await expect(button(page, '隐藏随机熵')).toBeVisible()
  await page.clock.fastForward(31000)
  await expect(button(page, '查看随机熵')).toBeVisible()
  await expect(button(page, '复制随机熵')).toHaveCount(0)
})

test('Worker 不可用时不产生任何账户', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'Worker', { value: undefined }))
  await page.goto('/#/ethereum-wallet')
  await button(page, '生成测试钱包').click()
  await expect(page.getByRole('alert')).toContainText('钱包计算失败')
  await expect(button(page, '复制地址')).toHaveCount(0)
})

test('确认离开钱包后，即使下一页还在加载，返回也不会恢复密钥', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/assets/Hash-*.js', async (route) => {
    await pending
    await route.continue()
  })
  await page.goto('/#/ethereum-wallet')
  await button(page, '生成测试钱包').click()
  await page.getByRole('button', { name: /^#0 / }).click()
  await button(page, '查看助记词').click()
  await expect(button(page, '隐藏助记词')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  try {
    await page.getByRole('link', { name: '哈希计算' }).click()
    await expect(page.getByText('加载中…')).toBeVisible()
    expect(await page.locator('ol ol li').count()).toBe(0)
    await page.getByRole('link', { name: 'Ethereum 测试钱包' }).click()
    await expect(page.getByText('暂无账户')).toBeVisible()
    await expect(button(page, '复制助记词')).toHaveCount(0)
  } finally {
    release()
  }
})

test('工具脚本缺失时保留导航和恢复入口', async ({ page }) => {
  await page.route('**/assets/Hash-*.js', (route) => route.abort())
  await page.goto('/#/hash')
  await expect(button(page, '重新加载页面')).toBeVisible()
  await page.getByRole('link', { name: '时间戳转换' }).click()
  await expect(button(page, 'Unix 秒')).toBeVisible()
})

test('延迟写入结束时，旧结果的复制反馈不会出现在新结果上', async ({ page }) => {
  await page.goto('/#/type-converter')
  const input = page.getByLabel('输入', { exact: true })
  const copy = button(page, '复制结果')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () =>
          new Promise<void>((resolve) =>
            window.addEventListener('finishCopy', () => resolve(), { once: true }),
          ),
      },
    })
  })
  await input.fill('41')
  await copy.click()
  await expect(copy).toBeDisabled()
  await input.fill('42')
  await input.fill('41')
  await page.evaluate(() => window.dispatchEvent(new Event('finishCopy')))
  await expect(copy).toBeEnabled()
  await expect(page.getByRole('status')).toBeEmpty()
  await copy.click()
  await page.evaluate(() => window.dispatchEvent(new Event('finishCopy')))
  await expect(page.getByRole('status')).toHaveText('已复制')
})

test('本地 WOFF2 字体覆盖常用字重，只有带哈希的字体使用长期缓存', async ({ page }) => {
  const fonts: string[] = []
  page.on('response', (response) => {
    if (response.request().resourceType() === 'font') fonts.push(response.url())
  })
  const home = await page.goto('/#/units')
  expect(home?.headers()['cache-control']).not.toContain('immutable')
  await page.waitForSelector('h1')
  const loaded = await page.evaluate(async () => {
    const weights = ['400', '500', '600', '700'].map((weight) => weight + ' 16px Quicksand')
    weights.push('400 16px "DM Mono"', '500 16px "DM Mono"')
    const faces = await Promise.all(weights.map((font) => document.fonts.load(font, '0xETH')))
    return faces.every(([face]) => face?.status === 'loaded')
  })
  expect(loaded).toBe(true)
  expect(new Set(fonts).size).toBe(3)
  for (const url of new Set(fonts)) {
    expect(new URL(url).origin).toBe(new URL(page.url()).origin)
    expect(url).toMatch(/-[\w-]+\.woff2$/)
    const response = await page.request.head(url)
    expect(response.headers()['cache-control']).toContain('max-age=31536000, immutable')
  }
})
