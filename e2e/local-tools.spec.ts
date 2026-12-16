import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })

test('编辑任一单位，超精度后清除其他值，切换 Token 精度和 Gas', async ({ page }) => {
  await page.goto('/#/units')
  await field(page, 'Wei').fill('1000000000000000001')
  await expect(field(page, 'ETH')).toHaveValue('1.000000000000000001')
  await field(page, 'Gwei').fill('1.1234567891')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(field(page, 'Wei')).toHaveValue('')
  await expect(button(page, '复制ETH')).toHaveCount(0)
  await button(page, 'ERC-20 Token').click()
  await button(page, '6').click()
  await field(page, '最小单位').fill('1000001')
  await expect(field(page, 'Token')).toHaveValue('1.000001')
  await button(page, '8').click()
  await expect(field(page, 'Token')).toHaveValue('0.01000001')
  await button(page, 'Gas 费用').click()
  await expect(page.getByText('0.000021', { exact: true })).toBeVisible()
})
test('地址二维码、校验错误、逐位比较及批量提取', async ({ page }) => {
  const addr = '0x52908400098527886E0F7030069857D2E4169EE7'
  const other = '0x0000000000000000000000000000000000000001'
  await page.goto('/#/addresses')
  await field(page, '地址或 bytes32').fill(addr.toLowerCase())
  await expect(page.locator('section svg title')).toHaveText('EIP-55 地址二维码')
  await field(page, '地址或 bytes32').fill(addr.replace('E', 'e'))
  await expect(page.getByRole('alert')).toContainText('EIP-55')
  await expect(button(page, '复制EIP-55')).toHaveCount(0)
  await expect(page.locator('section svg title')).toHaveCount(0)
  await button(page, '地址比较').click()
  await field(page, '地址 A').fill(other)
  await field(page, '地址 B').fill(other.slice(0, -1) + '2')
  await expect(page.locator('mark')).toHaveCount(2)
  await button(page, '批量处理').click()
  await field(page, '批量文本').fill([addr, other, addr.toLowerCase()].join(' '))
  await page.getByRole('checkbox').check()
  await expect(field(page, '提取结果')).toHaveValue(other + '\n' + addr)
})
test('哈希算法匹配、文件分块和清除结果', async ({ page }) => {
  await page.goto('/#/hash')
  await field(page, '输入数据').fill('abc')
  await field(page, '核对哈希').fill(createHash('sha256').update('abc').digest('hex'))
  await expect(page.getByText('匹配 SHA-256')).toBeVisible()
  await button(page, 'Hex').click()
  await field(page, '输入数据').fill('0xf')
  await expect(button(page, '复制SHA-256')).toHaveCount(0)
  await button(page, '文件').click()
  const buffer = Buffer.alloc(1024 * 1024 + 3, 0x55)
  await field(page, '选择文件').setInputFiles({
    name: 'file.bin',
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(
    page.getByText('0x' + createHash('sha256').update(buffer).digest('hex')),
  ).toBeVisible({ timeout: 15000 })
  await button(page, '移除').click()
  await expect(button(page, '复制SHA-256')).toHaveCount(0)
})
test('函数调用往返，拒绝错误选择器，按重载签名导入 ABI', async ({ page }) => {
  await page.goto('/#/abi')
  await expect(page.getByText('0xa9059cbb', { exact: true })).toBeVisible()
  await button(page, '解码').click()
  await expect(page.locator('code').filter({ hasText: '"42"' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Calldata', exact: true }).fill('0xdeadbeef')
  await expect(page.getByRole('alert')).toContainText('选择器')
  await expect(button(page, '复制解码结果')).toHaveCount(0)
  await button(page, '导入 ABI').click()
  const abi = ['uint', 'bool'].map((type) => ({ name: 'go', type: 'function', inputs: [{ type }] }))
  await field(page, '从文件导入').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(abi)),
  })
  await page.getByRole('combobox').selectOption({ label: 'function go(bool)' })
  await page.getByRole('textbox', { name: '参数值（JSON 数组）' }).fill('[true]')
  await expect(button(page, '复制Calldata')).toBeVisible()
  await button(page, '事件主题').click()
  await expect(page.getByText(/^0xddf252ad/)).toBeVisible()
})
test('十六进制、UTC、时间差和无效日期', async ({ page }) => {
  await page.goto('/#/timestamp')
  await field(page, '输入时间').fill('0x1')
  await button(page, 'UTC').click()
  await expect(field(page, '输入时间')).toHaveValue('1970-01-01 00:00:01.000')
  await button(page, '时间差').click()
  await field(page, '结束时间（UTC）').fill('1970-01-02 00:00:01.123')
  await expect(page.getByText('86400.123')).toBeVisible()
  await field(page, '输入时间').fill('2025-02-29 00:00')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, '复制总秒数')).toHaveCount(0)
})
test('手机导航访问五个工具，无溢出或外部请求', async ({ page }) => {
  const external: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).origin !== 'http://127.0.0.1:4173' || r.method() !== 'GET')
      external.push(r.resourceType())
  })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/#/type-converter')
  for (const name of ['地址工具', 'Ethereum 单位转换', '时间戳转换', '哈希计算', 'ABI 编解码']) {
    await button(page, '工具导航').click()
    await page.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  expect(external).toEqual([])
})

test.describe('夏令时', () => {
  test.use({ timezoneId: 'America/New_York' })
  test('回拨时转换保留第二个 01:30，跳时拒绝不存在的时刻', async ({ page }) => {
    await page.goto('/#/timestamp')
    const input = field(page, '输入时间')
    const unix = String(Date.UTC(2024, 10, 3, 6, 30) / 1000)
    await input.fill(unix)
    await button(page, '本地时间').click()
    await expect(input).toHaveValue('2024-11-03 01:30:00.000-05:00')
    await button(page, 'Unix 秒').click()
    await expect(input).toHaveValue(unix)
    await button(page, '本地时间').click()
    await input.fill('2024-03-10 02:30')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(button(page, '复制UTC')).toHaveCount(0)
  })
})

test('取消未完成的文件计算时终止 Worker 并清除状态', async ({ page }) => {
  await page.addInitScript(() => {
    // Hold the response to make cancellation independent of device speed.
    window.Worker = class extends Worker {
      override postMessage() {}
      override terminate() {
        super.terminate()
        document.documentElement.dataset.workerStopped = 'yes'
      }
    }
  })
  await page.goto('/#/hash')
  await button(page, '文件').click()
  await field(page, '选择文件').setInputFiles({
    name: 'test.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('abc'),
  })
  await button(page, '取消').click()
  await expect(page.locator('html')).toHaveAttribute('data-worker-stopped', 'yes')
  await expect(button(page, '复制SHA-256')).toHaveCount(0)
  await expect(field(page, '选择文件')).toHaveValue('')
})
