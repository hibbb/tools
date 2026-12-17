import { test, expect, type Page } from '@playwright/test'
import { encodeAbiParameters, zeroAddress, toHex } from 'viem'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const box = (p: Page, name: string) => p.getByRole('textbox', { name, exact: true })
const one = '0x0000000000000000000000000000000000000001'
const feed = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'
function priceRound(age = 0) {
  const time = BigInt(Math.floor(Date.now() / 1000) - age)
  return encodeAbiParameters(
    [
      { type: 'uint80' },
      { type: 'int256' },
      { type: 'uint256' },
      { type: 'uint256' },
      { type: 'uint80' },
    ],
    [1n, 2000n * 10n ** 8n, time, time, 1n],
  )
}
const forward = encodeAbiParameters(
  [{ type: 'bytes' }, { type: 'address' }],
  [toHex(1n, { size: 32 }), zeroAddress],
)
const reverse = encodeAbiParameters(
  [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
  ['example.eth', zeroAddress, zeroAddress],
)

declare global {
  interface Window {
    readerTest: { calls: string[]; mode: string; change: () => void }
  }
}
async function openReader(page: Page, tool: string) {
  await page.addInitScript(
    ({ one, forward, reverse, feed, round }) => {
      const events = new Map<string, Set<() => void>>()
      const mock: Window['readerTest'] = {
        mode: '',
        calls: [],
        change: () => events.get('chainChanged')?.forEach((fn) => fn()),
      }
      window.readerTest = mock
      Object.defineProperty(window, 'ethereum', {
        value: {
          on(event: string, f: () => void) {
            if (!events.has(event)) events.set(event, new Set())
            events.get(event)!.add(f)
          },
          removeListener(event: string, f: () => void) {
            events.get(event)?.delete(f)
          },
          async request({ method, params }: { method: string; params: unknown[] }) {
            mock.calls.push(method)
            if (method === 'eth_chainId') return mock.mode === 'wrong' ? '0x2' : '0x1'
            if (method === 'eth_getBlockByNumber')
              return {
                number: '0x1a00000',
                timestamp: '0x67600000',
                hash: '0x' + 'f'.repeat(64),
                baseFeePerGas: '0x3b9aca00',
              }
            if (method === 'eth_feeHistory')
              return {
                oldestBlock: '0x1a00000',
                baseFeePerGas: ['0x3b9aca00', '0x3b9aca00'],
                reward: [['0x0', '0x3b9aca00', '0x77359400']],
              }
            if (params[1] !== '0x1a00000') throw Error('Block required')
            if (method === 'eth_getBalance') {
              if (mock.mode === 'pending')
                return new Promise((resolve) => setTimeout(() => resolve('0x1234'), 500))
              if (params[0] === one) return '0xde0b6b3a7640000'
              throw Error('PRIVATE')
            }
            if (method === 'eth_call') {
              const { to, data } = params[0] as { to: string; data: string }
              if (to === feed) {
                if (mock.mode === 'no-price') throw Error('Feed unavailable')
                if (data === '0xfeaf968c') return round
                if (data === '0x313ce567') return '0x' + '8'.padStart(64, '0')
              }
              if (data.startsWith('0xb7d6ca64')) return reverse
              if (data.startsWith('0xa1472844')) return forward
              if (data === '0x313ce567') return '0x' + '6'.padStart(64, '0')
              if (data.startsWith('0x70a08231')) return '0x' + 'f4241'.padStart(64, '0')
            }
            throw Error('Unexpected RPC call')
          },
        },
      })
    },
    { one, forward, reverse, feed, round: priceRound() },
  )
  await page.goto(tool ? '/#/' + tool : '/')
  if (tool === 'gas' || tool === 'ens') await button(page, '钱包节点').click()
  await button(page, '选择钱包节点').click()
  await page.getByRole('button', { name: /浏览器默认钱包/ }).click()
  expect(await page.evaluate(() => window.readerTest.calls)).toEqual([])
}
const publicRpc = 'https://ethereum-rpc.publicnode.com/**'
test.beforeEach(async ({ page, context }) => {
  await context.route(publicRpc, (route) => route.abort())
  await page.setViewportSize({ width: 360, height: 760 })
})
test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const methods = await page.evaluate(() => window.readerTest?.calls ?? [])
  expect(
    methods.every((m) =>
      [
        'eth_chainId',
        'eth_getBlockByNumber',
        'eth_feeHistory',
        'eth_getBalance',
        'eth_call',
      ].includes(m),
    ),
  ).toBe(true)
})
test('CREATE2 标准向量、切换哈希和输入失效', async ({ page }) => {
  await page.goto('/#/create2')
  await button(page, '载入标准示例').click()
  const result = page.getByText('0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38', { exact: true })
  await expect(result).toBeVisible()
  await button(page, 'Init Code Hash').click()
  await expect(result).toBeVisible()
  await box(page, 'Salt').fill('-1')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, '复制预测地址')).toHaveCount(0)
})
test('Merkle 树切换叶子、验证和篡改证明', async ({ page }) => {
  await page.goto('/#/merkle')
  await button(page, '载入示例').click()
  await button(page, '生成 Merkle Tree').click()
  await expect(page.getByText(/^0x8a85cf898/)).toBeVisible()
  await page.getByRole('combobox').selectOption('1')
  await button(page, '带入验证 →').click()
  await expect(page.getByText('验证通过')).toBeVisible()
  await box(page, 'Proof').fill('[]')
  await expect(page.getByText(/验证失败/)).toBeVisible()
  await button(page, '生成树').click()
  await button(page, '清空').click()
  await expect(button(page, '复制完整 JSON')).toHaveCount(0)
})
test('Gas 估算和网络切换清除报价', async ({ page }) => {
  await openReader(page, 'gas')
  await button(page, '刷新 Gas').click()
  await expect(page.getByText('0.000042', { exact: true })).toBeVisible()
  await expect(page.getByText('≈ $0.084 USD', { exact: true })).toBeVisible()
  await box(page, 'Gas 用量').fill('100000')
  await expect(page.getByText('≈ $0.40 USD', { exact: true })).toBeVisible()
  await box(page, 'Gas 用量').fill('0')
  await expect(page.getByText(/≈ \$/)).toHaveCount(0)
  await box(page, 'Gas 用量').fill('100000')
  await expect(page.getByText('0.0002', { exact: true })).toBeVisible()
  await page.evaluate(() => window.readerTest.change())
  await expect(page.getByRole('alert')).toContainText('重新选择')
  await expect(button(page, '复制预估费用 · ETH')).toHaveCount(0)
})
test('批量查询去重、局部失败与 ERC-20 精度', async ({ page }) => {
  await openReader(page, 'balances')
  await box(page, '账户地址').fill([one, zeroAddress, one].join('\n'))
  await button(page, '查询余额').click()
  await expect(page.getByText('查询成功 1 / 2')).toBeVisible()
  await expect(page.getByText('1 ETH', { exact: true })).toBeVisible()
  await button(page, 'ERC-20').click()
  await expect(button(page, '复制当前列表')).toHaveCount(0)
  await box(page, '代币合约地址').fill(one)
  await button(page, '查询余额').click()
  await expect(page.getByText('2.000002', { exact: true })).toBeVisible()
  await button(page, '清空').click()
  await expect(button(page, '复制当前列表')).toHaveCount(0)
})
test('取消查询与错误链保护', async ({ page }) => {
  await openReader(page, 'balances')
  await box(page, '账户地址').fill(one)
  await page.evaluate(() => (window.readerTest.mode = 'pending'))
  await button(page, '查询余额').click()
  await button(page, '查询中 · 取消').click()
  await page.evaluate(() => (window.readerTest.mode = 'wrong'))
  await button(page, '查询余额').click()
  await expect(page.getByRole('alert')).toContainText('Ethereum 主网')
  await expect(button(page, '复制当前列表')).toHaveCount(0)
})
test('ENS 正向和反向一致性检查', async ({ page }) => {
  await openReader(page, 'ens')
  const input = box(page, 'ENS 名称或地址')
  await input.fill('EXAMPLE.eth')
  await button(page, '解析地址').click()
  await expect(page.getByText(one, { exact: true })).toBeVisible()
  await input.fill(one)
  await button(page, '反查主名称').click()
  await expect(page.getByText('主名称 · 已复核')).toBeVisible()
  await input.fill(zeroAddress)
  await button(page, '反查主名称').click()
  await expect(page.getByRole('alert')).toContainText('不一致')
  await expect(button(page, '复制主名称 · 已复核')).toHaveCount(0)
})
test('桌面导航在常见笔记本高度可见全部工具', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/#/gas')
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(13)
  await expect(page.getByRole('link', { name: 'ETH 包装与解包' })).toBeInViewport({ ratio: 1 })
})
test('Gas 自动刷新仅在启用后运行，离开页面即停止', async ({ page }) => {
  await page.clock.install()
  await openReader(page, 'gas')
  await button(page, '刷新 Gas').click()
  await expect(page.getByText('0.000042', { exact: true })).toBeVisible()
  const reads = () =>
    page.evaluate(() => window.readerTest.calls.filter((m) => m === 'eth_feeHistory').length)
  await page.clock.fastForward(16000)
  expect(await reads()).toBe(1)
  await page.getByRole('checkbox').check()
  await page.clock.fastForward(16000)
  await expect.poll(reads).toBe(2)
  await button(page, '工具导航').click()
  await page.getByRole('link', { name: 'ENS 查询' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ENS 查询')
  await page.clock.fastForward(31000)
  expect(await reads()).toBe(2)
})

test('首页默认显示 Gas Tracker，用量在图表和费用之间', async ({ page }) => {
  await page.clock.install()
  const requests: unknown[] = []
  await page.context().route(publicRpc, async (route) => {
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    requests.push(route.request().postDataJSON())
    await route.fulfill({
      headers,
      json: [
        {
          jsonrpc: '2.0',
          id: 2,
          result: {
            oldestBlock: '0x10',
            baseFeePerGas: Array(13).fill('0x3b9aca00'),
            reward: Array(12).fill(['0x0', '0x1', '0x2']),
          },
        },
        {
          jsonrpc: '2.0',
          id: 3,
          result: {
            number: '0x1b',
            hash: '0x' + '11'.repeat(32),
            timestamp: toHex(Math.floor(Date.now() / 1000)),
            baseFeePerGas: '0x3b9aca00',
          },
        },
        { jsonrpc: '2.0', id: 5, result: toHex(8n, { size: 32 }) },
        { jsonrpc: '2.0', id: 4, result: priceRound(73 * 60) },
        { jsonrpc: '2.0', id: 1, result: requests.length === 1 ? '0x1' : '0x5' },
      ],
    })
  })
  await page.goto('/')
  await expect(page).toHaveURL(/#\/gas$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gas Tracker')
  await expect(page.getByText('中 · P50')).toBeVisible()
  await expect(page.locator('[aria-label="历史基础费"] > div')).toHaveCount(12)
  await expect(page.getByText(/区块 #27 · 区块时间/)).toBeVisible()
  expect(requests).toEqual([
    [
      { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 2, method: 'eth_feeHistory', params: ['0xc', 'latest', [10, 50, 90]] },
      { jsonrpc: '2.0', id: 3, method: 'eth_getBlockByNumber', params: ['latest', false] },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'eth_call',
        params: [{ to: feed, data: '0xfeaf968c' }, 'latest'],
      },
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'eth_call',
        params: [{ to: feed, data: '0x313ce567' }, 'latest'],
      },
    ],
  ])
  const chart = await page.locator('[aria-label="历史基础费"]').boundingBox()
  const usage = await box(page, 'Gas 用量').boundingBox()
  const fees = await page.getByText('低 · P10').boundingBox()
  expect(chart!.y + chart!.height).toBeLessThan(usage!.y)
  expect(usage!.y + usage!.height).toBeLessThan(fees!.y)
  await expect(page.getByText('ETH/USD · $2000', { exact: true })).toBeVisible()
  await expect(page.getByText('≈ $0.042 USD', { exact: true })).toHaveCount(3)
  await page.clock.fastForward(121000)
  await expect(page.getByText('Chainlink 报价已过期')).toBeVisible()
  await expect(page.getByText('≈ $0.042 USD', { exact: true })).toHaveCount(0)
  await expect(page.getByText('中 · P50')).toBeVisible()
  await page.clock.fastForward(180000)
  await expect(page.getByRole('alert')).toContainText('报价已超过')
  await expect(page.getByText('中 · P50')).toHaveCount(0)
  await button(page, '刷新 Gas').click()
  await expect(page.getByRole('alert')).toContainText('公共节点查询失败')
  await expect(page.getByText('中 · P50')).toHaveCount(0)
  await expect(page.locator('[aria-label="历史基础费"]')).toHaveCount(0)
  await button(page, '钱包节点').click()
  await expect(button(page, '选择钱包节点')).toBeVisible()
})
test('ENS 默认使用 Resolvio，按需查询，切换来源或修改输入后清空记录', async ({ page, context }) => {
  const urls: string[] = []
  const name = 'example.eth'
  const profile = {
    name,
    addresses: [
      { chain: 'eth', coin: 60, value: one, exists: true },
      { chain: 'base', coin: 2147492101, value: one, exists: true },
    ],
    texts: [{ key: 'avatar', exists: true, value: 'https://example.invalid/avatar' }],
    contenthash: { exists: true, value: 'ipfs://content' },
  }
  await context.route('https://api.resolvio.xyz/**', (route) => {
    const url = route.request().url()
    urls.push(url)
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: url.includes('/reverse/')
        ? { name, profile, address: one, hasReverseRecord: true }
        : profile,
    })
  })
  const response = await page.goto('/#/ens')
  expect(response?.headers()['content-security-policy']).toContain("connect-src 'none'")
  await expect(button(page, 'Resolvio')).toHaveAttribute('aria-pressed', 'true')
  const input = box(page, 'ENS 名称或地址')
  await input.fill('EXAMPLE.eth')
  await expect(page.getByText(name, { exact: true })).toBeVisible()
  expect(urls).toEqual([])
  await button(page, '解析地址').click()
  await expect(page.getByText('ipfs://content')).toBeVisible()
  await expect(page.getByText('Base', { exact: true })).toBeVisible()
  await expect(page.locator('main img,main a')).toHaveCount(0)
  await input.fill(one)
  await expect(page.getByText('ipfs://content')).toHaveCount(0)
  await button(page, '反查主名称').click()
  await expect(page.getByText('主名称 · 资料匹配')).toBeVisible()
  await button(page, '钱包节点').click()
  await expect(page.getByText('ipfs://content')).toHaveCount(0)
  await expect(button(page, '选择钱包节点')).toBeVisible()
  expect(urls).toEqual([
    'https://api.resolvio.xyz/ens/v2/profile/example.eth',
    'https://api.resolvio.xyz/ens/v2/reverse/' + one + '/profile',
  ])
})
test('Resolvio 限流和响应名称异常均不产生可复制的旧数据', async ({ context, page }) => {
  let count = 0
  await context.route('https://api.resolvio.xyz/**', async (route) => {
    count++
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (count === 1) return route.fulfill({ status: 429, headers, body: '' })
    if (count === 2) return route.fulfill({ headers, json: { name: 'wrong.eth' } })
    await route.abort()
  })
  await page.goto('/#/ens')
  await box(page, 'ENS 名称或地址').fill('example.eth')
  await button(page, '解析地址').click()
  await expect(page.getByRole('alert')).toContainText('请求过于频繁')
  await button(page, '解析地址').click()
  await expect(page.getByRole('alert')).toContainText('名称与查询不一致')
  await expect(button(page, '复制ETH 地址')).toHaveCount(0)
  expect(count).toBe(2)
})

test('行情失败保留 ETH，自动刷新保留手动价格，可切回链上价格', async ({ page }) => {
  await page.clock.install()
  await openReader(page, 'gas')
  await page.evaluate(() => {
    window.readerTest.mode = 'no-price'
  })
  await button(page, '刷新 Gas').click()
  await expect(page.getByText('Chainlink 报价不可用或已过期')).toBeVisible()
  await expect(page.getByText('0.000042', { exact: true })).toBeVisible()
  const calls = await page.evaluate(() => window.readerTest.calls)
  await button(page, '手动输入价格').click()
  const input = box(page, 'ETH/USD 手动价格')
  await input.fill('2500')
  await expect(page.getByText('≈ $0.105 USD', { exact: true })).toBeVisible()
  await box(page, 'Gas 用量').fill('100000')
  await expect(page.getByText('≈ $0.50 USD', { exact: true })).toBeVisible()
  await input.fill('0')
  await expect(page.getByText(/≈ \$/)).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('请输入大于 0')
  await input.fill('2500')
  expect(await page.evaluate(() => window.readerTest.calls)).toEqual(calls)
  await page.evaluate(() => {
    window.readerTest.mode = ''
  })
  await page.getByRole('checkbox').check()
  await page.clock.fastForward(16000)
  await expect
    .poll(() =>
      page.evaluate(() => window.readerTest.calls.filter((m) => m === 'eth_feeHistory').length),
    )
    .toBe(2)
  await expect(input).toHaveValue('2500')
  await expect(page.getByText('≈ $0.50 USD', { exact: true })).toBeVisible()
  await button(page, '恢复 Chainlink').click()
  await expect(page.getByText('ETH/USD · $2000', { exact: true })).toBeVisible()
  await expect(page.getByText('≈ $0.40 USD', { exact: true })).toBeVisible()
})
