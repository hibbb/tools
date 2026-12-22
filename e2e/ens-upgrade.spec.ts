import { test, expect } from '@playwright/test'

test('ENS 升级只接受一个规范化名称，不预填参数或自动连接', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/?name=ignored.eth#/ens-upgrade')
  const input = page.getByRole('textbox', { name: 'ENS 名称' })
  await expect(input).toHaveValue('')
  await expect(page.getByText('主网查询与钱包迁移')).toBeAttached()
  await expect(page.locator('main details')).toHaveCount(0)
  await expect(page.getByRole('group', { name: '历史日志来源' })).toHaveCount(0)
  await input.fill('sub.example.eth')
  await expect(page.getByRole('alert')).toContainText('二级')
  await input.fill(' Example.ETH ')
  await expect(page.getByText('规范化名称 · example.eth')).toBeVisible()
  await expect(page.getByRole('button', { name: '检查名称', exact: true })).toBeEnabled()
  await input.fill('other.eth')
  await expect(page.getByLabel('解析器部署交易哈希')).toHaveCount(0)
  await page.context().route('https://ethereum-rpc.publicnode.com/**', async (route) => {
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    expect(route.request().postDataJSON().method).toBe('eth_chainId')
    await route.fulfill({ headers, json: { jsonrpc: '2.0', id: 1, result: '0x5' } })
  })
  await page.getByRole('button', { name: '检查名称', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('主网')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ENS 升级在错误网络、合约不匹配及账户变化时停止', async ({ page }) => {
  const calls: string[] = []
  let chain = '0x5'
  let delayBlock = false
  let releaseBlock: (() => void) | undefined
  await page.exposeFunction('upgradeRead', async (method: string) => {
    calls.push(method)
    if (method === 'eth_chainId') return chain
    if (method === 'eth_requestAccounts' || method === 'eth_accounts')
      return ['0x' + '1'.repeat(40)]
    if (method === 'eth_getBlockByNumber') {
      if (delayBlock) {
        delayBlock = false
        await new Promise<void>((resolve) => {
          releaseBlock = resolve
        })
      }
      return {
        number: '0x50',
        hash: '0x' + '1'.repeat(64),
        timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16),
      }
    }
    if (method === 'eth_getCode') return '0x'
    throw Error('unexpected method')
  })
  await page.addInitScript(() => {
    const events = new Map<string, () => void>()
    const mock = window as unknown as { upgradeRead: (m: string) => Promise<unknown> }
    Object.defineProperty(window, 'ethereum', {
      value: {
        request: ({ method }: { method: string }) => mock.upgradeRead(method),
        on: (event: string, f: () => void) => events.set(event, f),
        removeListener: (event: string) => events.delete(event),
      },
    })
    window.addEventListener('mockChange', () => events.get('accountsChanged')?.())
  })
  await page.goto('/#/ens-upgrade')
  await page.getByRole('button', { name: '连接钱包' }).click()
  await page.getByRole('button', { name: /浏览器默认钱包/ }).click()
  const input = page.getByLabel('ENS 名称')
  await input.fill('example.eth')
  const preview = page.getByRole('button', { name: '检查名称', exact: true })
  await preview.click()
  await expect(page.getByRole('alert')).toContainText('主网')
  expect(calls).toEqual(['eth_requestAccounts', 'eth_chainId'])
  chain = '0x1'
  await preview.click()
  await expect(page.getByRole('alert')).toContainText('合约版本')
  await input.fill('next.eth')
  await expect(page.getByRole('alert')).toHaveCount(0)
  delayBlock = true
  await preview.click()
  await expect.poll(() => !!releaseBlock).toBe(true)
  await expect(preview).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('mockChange')))
  await expect(page.getByRole('alert')).toContainText('重新连接')
  await expect(page.getByText('正在读取名称信息…')).toHaveCount(0)
  await expect(preview).toBeEnabled()
  await page.getByRole('button', { name: '连接钱包' }).click()
  await page.getByRole('button', { name: /浏览器默认钱包/ }).click()
  await preview.click()
  await expect(page.getByRole('alert')).toContainText('合约版本')
  const count = calls.length
  releaseBlock?.()
  await expect(preview).toBeEnabled()
  await expect(page.getByRole('alert')).toContainText('合约版本')
  expect(calls).toHaveLength(count)
  expect(calls).not.toContain('eth_sendTransaction')
})

test('解析器部署进度跨刷新和工具切换恢复，交易哈希可查阅', async ({ page }) => {
  const owner = '0x' + '11'.repeat(20),
    hash = '0x' + 'ab'.repeat(32)
  await page.goto('/#/ens-upgrade')
  const payload = {
    name: 'example.eth',
    owner,
    manager: owner,
    wrapped: false,
    indexed: true,
    reservedExpiry: '3500000000',
    destination: owner,
    oldDestination: owner,
    primary: false,
    nextResolver: '0x' + '22'.repeat(20),
    action: 'prepare',
    records: JSON.stringify([{ kind: 'address', coin: '60', value: owner }]),
  }
  await page.evaluate(
    ({ payload, hash }) =>
      localStorage.setItem(
        'tools:transaction:v1:ens-upgrade',
        JSON.stringify({
          version: 1,
          id: '11111111-2222-4111-8111-000000000001',
          phase: 'prepared',
          hash,
          payload,
          updatedAt: Date.now(),
        }),
      ),
    { payload, hash },
  )
  await page.reload()
  await expect(page.getByLabel('ENS 名称')).toHaveValue('example.eth')
  await expect(page.getByText('已恢复解析器部署进度')).toBeVisible()
  await expect(page.getByRole('link', { name: '在 Etherscan 查看交易 ' + hash })).toHaveAttribute(
    'href',
    'https://etherscan.io/tx/' + hash,
  )
  await page.getByRole('link', { name: '时间戳转换' }).click()
  await page.getByRole('link', { name: 'ENS 升级' }).click()
  await expect(page.getByText('已恢复解析器部署进度')).toBeVisible()
  await expect(page.getByRole('button', { name: '连接钱包' })).toBeVisible()
})

test('恢复草稿不延长七天期限，可以单独清空', async ({ page }) => {
  await page.goto('/#/ens-upgrade')
  const name = page.getByLabel('ENS 名称', { exact: true })
  await name.fill('example.eth')
  const stored = () => page.evaluate(() => localStorage.getItem('tools:ens-upgrade:draft:v1'))
  await expect.poll(stored).toContain('example.eth')
  const before = await stored()
  await page.reload()
  await expect(name).toHaveValue('example.eth')
  expect(await stored()).toBe(before)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '清空草稿' }).click()
  await expect(name).toHaveValue('')
  await expect.poll(stored).toBeNull()
})
