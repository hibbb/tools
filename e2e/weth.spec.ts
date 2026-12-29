import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { keccak256, toHex } from 'viem'

const code = readFileSync('e2e/fixtures/weth9/runtime.hex', 'utf8').trim()
const account = '0x1111111111111111111111111111111111111111'
const contract = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
type Fake = {
  mode: string
  emit: (event: string) => void
  calls: string[]
  sent: Record<string, string>[]
}
declare global {
  interface Window {
    fake: Fake
    second: Fake
  }
}

async function install(page: Page, mode = '') {
  await page.addInitScript(
    ({ code, account, contract, mode, topics }) => {
      function createWallet() {
        const events = new Map<string, Set<() => void>>()
        const fake: Fake = {
          mode,
          calls: [],
          sent: [],
          emit(name) {
            events.get(name)?.forEach((fn) => fn())
          },
        }
        const hash = '0x' + 'ab'.repeat(32)
        const provider = {
          on(name: string, fn: () => void) {
            if (!events.has(name)) events.set(name, new Set())
            events.get(name)!.add(fn)
          },
          removeListener(name: string, fn: () => void) {
            events.get(name)?.delete(fn)
          },
          async request({ method, params }: { method: string; params: Record<string, string>[] }) {
            fake.calls.push(method)
            if (
              ['eth_getCode', 'eth_call', 'eth_getBalance'].includes(method) &&
              String(params[1]) !== '0x10'
            )
              throw Error('Missing snapshot')
            const tx = params?.[0]
            if ((method === 'eth_call' || method === 'eth_estimateGas') && tx && 'chainId' in tx)
              throw { code: -32602 }
            switch (method) {
              case 'eth_requestAccounts':
                if (fake.mode === 'reject-connect') throw { code: 4001 }
                return [account]
              case 'eth_accounts':
                return [fake.mode === 'account' ? contract : account]
              case 'eth_chainId':
                return fake.mode === 'wrong' ? '0xa' : '0x1'
              case 'eth_getCode':
                return fake.mode === 'tamper' ? '0x' : code
              case 'eth_getBalance':
                return fake.mode === 'poor' ? '0x0' : '0x1bc16d674ec80000'
              case 'eth_call':
                if (tx?.data?.startsWith('0x70a08231'))
                  return (
                    '0x' +
                    (fake.mode === 'less' ? 5n * 10n ** 17n : 10n ** 18n)
                      .toString(16)
                      .padStart(64, '0')
                  )
                if (fake.mode === 'revert') throw Error('revert')
                if (fake.mode === 'race') fake.emit('chainChanged')
                return '0x'
              case 'eth_estimateGas':
                if (fake.mode === 'estimate-error')
                  throw {
                    code: -32603,
                    data: {
                      originalError: { code: -32000, message: 'insufficient funds PRIVATE_PARAMS' },
                    },
                  }
                return '0xc350'
              case 'eth_getBlockByNumber':
                return {
                  number: String(params[0]) === '0x11' ? '0x11' : '0x10',
                  timestamp:
                    fake.mode === 'stale-head'
                      ? '0x1'
                      : '0x' + Math.floor(Date.now() / 1000).toString(16),
                  hash:
                    '0x' +
                    (fake.mode === 'reorg' && String(params[0]) !== 'latest' ? 'ff' : 'aa').repeat(
                      32,
                    ),
                  baseFeePerGas: '0x3b9aca00',
                }
              case 'eth_gasPrice':
                if (fake.mode === 'no-prices') throw { code: -32601 }
                return fake.mode === 'stale-price' ? '0x1' : '0x77359400'
              case 'eth_maxPriorityFeePerGas':
                if (fake.mode === 'cancel-price') throw { code: 4001 }
                if (['fallback', 'stale-price', 'no-prices'].includes(fake.mode))
                  throw { code: 4200 }
                return fake.mode === 'high' ? '0x1000000000000' : '0x3b9aca00'
              case 'eth_sendTransaction':
                fake.sent.push(tx!)
                if (fake.mode === 'prompt')
                  await new Promise<void>((resolve) =>
                    window.addEventListener('finishPrompt', () => resolve(), { once: true }),
                  )
                if (fake.mode === 'reject') throw { code: 4001 }
                if (fake.mode === 'lost') throw Error('lost')
                return hash
              case 'eth_getTransactionByHash': {
                const sent = fake.sent[0]!
                return {
                  ...sent,
                  hash,
                  nonce: '0x1',
                  input: sent.data,
                  blockNumber: '0x11',
                  blockHash: '0x' + 'aa'.repeat(32),
                }
              }
              case 'eth_getTransactionReceipt': {
                if (fake.mode === 'receipt-chain') fake.mode = 'wrong'
                const sent = fake.sent[0]!
                const wrap = sent.data === '0xd0e30db0'
                return {
                  status: '0x1',
                  blockNumber: fake.mode === 'incomplete' ? undefined : '0x11',
                  blockHash: '0x' + (fake.mode === 'orphan' ? 'bb' : 'aa').repeat(32),
                  transactionHash: hash,
                  from: account,
                  to: contract,
                  logs: [
                    {
                      address: contract,
                      topics: [
                        wrap ? topics[0] : topics[1],
                        '0x' + account.slice(2).padStart(64, '0'),
                      ],
                      data: wrap
                        ? '0x' + sent.value!.slice(2).padStart(64, '0')
                        : '0x' + sent.data!.slice(10),
                    },
                  ],
                }
              }
              default:
                throw Error(method)
            }
          },
        }
        return { fake, provider }
      }
      const primary = createWallet()
      const secondary = createWallet()
      window.fake = primary.fake
      window.second = secondary.fake
      Object.defineProperty(window, 'ethereum', { value: primary.provider })
      Object.defineProperty(window, 'testSecondary', { value: secondary.provider })
    },
    {
      code,
      account,
      contract,
      mode,
      topics: ['Deposit', 'Withdrawal'].map((name) => keccak256(toHex(name + '(address,uint256)'))),
    },
  )
  await page.goto('/#/weth')
  await expect(button(page, '连接钱包')).toBeVisible()
  expect(await page.evaluate(() => window.fake.calls)).toEqual([])
}
async function connectDefault(page: Page) {
  await button(page, '连接钱包').click()
  await page.getByRole('button', { name: /浏览器默认钱包/ }).click()
}
async function setup(page: Page, mode = '') {
  await install(page, mode)
  await connectDefault(page)
}
async function setMode(page: Page, mode: string) {
  await page.evaluate((mode) => {
    window.fake.mode = mode
  }, mode)
}
async function prepare(page: Page) {
  await page.getByLabel('支付').fill('0.5')
  await button(page, '预览包装').click()
  await expect(button(page, '确认并在钱包中签名')).toBeVisible()
}

for (const wrap of [true, false]) {
  test(wrap ? '包装 ETH' : '解包 WETH', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 790 })
    await setup(page)
    if (!wrap) await button(page, '切换包装与解包').click()
    await page.getByLabel('支付').fill('0.000000000000000001')
    await button(page, wrap ? '预览包装' : '预览解包').click()
    const confirm = button(page, '确认并在钱包中签名')
    await expect(confirm).toBeVisible()
    expect(await page.evaluate(() => window.fake.sent.length)).toBe(0)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
    await confirm.evaluate((el) => {
      ;(el as HTMLButtonElement).click()
      ;(el as HTMLButtonElement).click()
    })
    await expect(page.getByText(/交易已上链/)).toBeVisible()
    expect(await page.evaluate(() => window.fake.sent)).toEqual([
      {
        from: account,
        to: contract,
        chainId: '0x1',
        gas: '0xea60',
        maxFeePerGas: '0xb2d05e00',
        maxPriorityFeePerGas: '0x3b9aca00',
        data: wrap ? '0xd0e30db0' : '0x2e1a7d4d' + '0'.repeat(63) + '1',
        value: wrap ? '0x1' : '0x0',
      },
    ])
    expect(
      await page.evaluate(() => window.fake.calls.filter((name) => name.includes('sign'))),
    ).toEqual([])
  })
}
test('非主网、代码异常和手续费异常均阻止提交', async ({ page }) => {
  await setup(page, 'wrong')
  await expect(page.getByRole('alert')).toContainText('仅支持')
  await setMode(page, 'tamper')
  await connectDefault(page)
  await expect(page.getByRole('alert')).toContainText('合约代码')
  await setMode(page, 'high')
  await connectDefault(page)
  await page.getByLabel('支付').fill('1')
  await button(page, '预览包装').click()
  await expect(page.getByRole('alert')).toContainText('保护限额')
  await button(page, '切换包装与解包').click()
  await page.getByLabel('支付').fill('1.000000000000000001')
  await button(page, '预览解包').click()
  await expect(page.getByRole('alert')).toContainText('WETH 余额不足')
  expect(await page.evaluate(() => window.fake.sent.length)).toBe(0)
})
for (const mode of ['account', 'wrong', 'poor', 'tamper', 'revert', 'race', 'reorg']) {
  test('签名前复核，拒绝异常条件 ' + mode, async ({ page }) => {
    await setup(page)
    await prepare(page)
    await setMode(page, mode)
    await button(page, '确认并在钱包中签名').click()
    await expect(page.getByRole('alert')).toBeVisible()
    expect(await page.evaluate(() => window.fake.sent.length)).toBe(0)
  })
}
test('账户变化撤销预览，拒签允许重试，广播不明禁止重发', async ({ page }) => {
  await setup(page)
  await prepare(page)
  await page.evaluate(() => window.fake.emit('accountsChanged'))
  await expect(button(page, '确认并在钱包中签名')).toHaveCount(0)
  await connectDefault(page)
  await prepare(page)
  await setMode(page, 'reject')
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('已取消')
  await setMode(page, 'lost')
  await prepare(page)
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('无法确认')
  await expect(button(page, '预览包装')).toHaveCount(0)
})

test('过期预览不可发送', async ({ page }) => {
  await page.clock.install()
  await setup(page)
  await prepare(page)
  await page.clock.fastForward(301000)
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('已过期')
  expect(await page.evaluate(() => window.fake.sent.length)).toBe(0)
})

test('公开页面限制嵌入与直接外连，未安装钱包时不继续', async ({ page }) => {
  const response = await page.goto('/#/weth')
  const csp = response?.headers()['content-security-policy']
  expect(csp).toContain("frame-ancestors 'none'")
  expect(csp).toContain("connect-src 'none'")
  await button(page, '连接钱包').click()
  await expect(page.getByRole('alert')).toContainText('未检测到浏览器钱包')
  await expect(button(page, '确认并在钱包中签名')).toHaveCount(0)
})

test('不支持优先费查询时使用钱包节点 Gas 价格，预览不触发签名', async ({ page }) => {
  await setup(page, 'fallback')
  await prepare(page)
  await expect(page.getByText('0.00018 ETH', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.fake.calls)).toContain('eth_gasPrice')
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(0)
})
for (const [mode, expected] of [
  ['estimate-error', 'eth_estimateGas，-32000'],
  ['no-prices', 'eth_gasPrice，-32601'],
  ['stale-price', '无法可靠估算优先费'],
  ['cancel-price', '钱包已取消请求'],
  ['revert', '合约模拟已回退'],
] as const) {
  test('预览失败安全提示 ' + mode, async ({ page }) => {
    await setup(page, mode)
    await page.getByLabel('支付').fill('0.5')
    await button(page, '预览包装').click()
    await expect(page.getByRole('alert')).toContainText(expected)
    await expect(page.getByRole('alert')).not.toContainText('PRIVATE_PARAMS')
    await expect(button(page, '确认并在钱包中签名')).toHaveCount(0)
    expect(await page.evaluate(() => window.fake.sent)).toHaveLength(0)
    if (mode === 'cancel-price')
      expect(await page.evaluate(() => window.fake.calls)).not.toContain('eth_gasPrice')
  })
}

async function installMultiple(page: Page) {
  await install(page)
  await page.evaluate(() => {
    const first = Reflect.get(window, 'ethereum')
    const provider = Reflect.get(window, 'testSecondary')
    const announce = (n: number, name: string, provider: unknown) => {
      const info = {
        uuid: '11111111-2222-4333-8444-00000000000' + n,
        name,
        rdns: 'io.wallet' + n,
        icon:
          n === 1
            ? 'data:image/svg+xml,' +
              encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15"/></svg>',
              )
            : 'https://example.com/untrusted.png',
      }
      window.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', { detail: { info, provider } }),
      )
    }
    window.addEventListener('eip6963:requestProvider', () => {
      announce(1, 'Alpha', first)
      announce(1, 'Alpha', first)
      announce(3, 'Duplicate', first)
      announce(4, 'Invalid', {})
    })
    window.addEventListener('test:late', () => {
      announce(2, 'Beta', provider)
      announce(2, 'Impostor', { ...provider })
    })
  })
}

test('多钱包发现、去重、延迟注入、取消和切换', async ({ page }) => {
  await installMultiple(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await button(page, '连接钱包').click()
  const dialog = page.getByRole('dialog', { name: '选择钱包' })
  await expect(dialog.getByRole('button', { name: /Alpha/ })).toHaveCount(1)
  await expect(dialog.getByText(/浏览器默认钱包|Invalid|Duplicate/)).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('test:late')))
  await expect(dialog.getByRole('button', { name: /Beta/ })).toBeVisible()
  await expect(dialog.getByText('Impostor')).toHaveCount(0)
  await expect(dialog.locator('img')).toHaveCount(1)
  await expect
    .poll(() => dialog.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBe(32)
  await button(page, '重新检测').click()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(await page.evaluate(() => [window.fake.calls, window.second.calls])).toEqual([[], []])
  await button(page, '连接钱包').click()
  await dialog.getByRole('button', { name: /Beta/ }).click()
  await expect(page.getByText('Beta', { exact: true })).toBeVisible()
  await prepare(page)
  await page.evaluate(() => window.fake.emit('chainChanged'))
  await expect(button(page, '确认并在钱包中签名')).toBeVisible()
  await button(page, '断开').click()
  await expect(button(page, '确认并在钱包中签名')).toHaveCount(0)
  await button(page, '连接钱包').click()
  await dialog.getByRole('button', { name: /Alpha/ }).click()
  await expect(page.getByText('Alpha', { exact: true })).toBeVisible()
  await page.evaluate(() => window.second.emit('disconnect'))
  await expect(button(page, '断开')).toBeVisible()
  await page.evaluate(() => window.fake.emit('accountsChanged'))
  await expect(button(page, '连接钱包')).toBeVisible()
})
test('选中钱包拒绝连接不尝试其他钱包', async ({ page }) => {
  await installMultiple(page)
  await button(page, '连接钱包').click()
  await page.evaluate(() => {
    window.second.mode = 'reject-connect'
    window.dispatchEvent(new Event('test:late'))
  })
  await page.getByRole('button', { name: /Beta/ }).click()
  await expect(page.getByRole('alert')).toContainText('已取消钱包连接')
  expect(await page.evaluate(() => window.fake.calls)).toEqual([])
})
test('仅通过所选钱包发送与跟踪', async ({ page }) => {
  await installMultiple(page)
  await button(page, '连接钱包').click()
  await page.evaluate(() => window.dispatchEvent(new Event('test:late')))
  await page.getByRole('button', { name: /Beta/ }).click()
  await prepare(page)
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByText(/交易已上链/)).toBeVisible()
  expect(await page.evaluate(() => window.fake.calls)).toEqual([])
  expect(await page.evaluate(() => window.second.sent.length)).toBe(1)
  expect(await page.evaluate(() => window.second.calls)).toContain('eth_getTransactionReceipt')
})

test('预览与签名前余额改变时全部按钮仅使用重新核验的余额', async ({ page }) => {
  await setup(page)
  await button(page, '切换包装与解包').click()
  await button(page, '全部').click()
  await setMode(page, 'less')
  await button(page, '预览解包').click()
  await expect(page.getByRole('alert')).toContainText('WETH 余额不足')
  await button(page, '全部').click()
  await expect(page.getByLabel('支付')).toHaveValue('0.5')
  await setMode(page, '')
  await page.getByLabel('支付').fill('1')
  await button(page, '预览解包').click()
  await expect(button(page, '确认并在钱包中签名')).toBeVisible()
  await setMode(page, 'less')
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('WETH 余额不足')
  await button(page, '全部').click()
  await expect(page.getByLabel('支付')).toHaveValue('0.5')
  await setMode(page, 'reorg')
  await button(page, '刷新余额').click()
  await expect(page.getByRole('alert')).toContainText('区块已变化')
  await expect(button(page, '全部')).toHaveCount(0)
  await setMode(page, '')
  await button(page, '刷新余额').click()
  await expect(button(page, '全部')).toBeEnabled()
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(0)
})

for (const mode of ['incomplete', 'orphan', 'receipt-chain']) {
  test('异常回执不解除交易锁，重新核查不重发 ' + mode, async ({ page }) => {
    await setup(page)
    await prepare(page)
    await setMode(page, mode)
    await button(page, '确认并在钱包中签名').click()
    await expect(button(page, '重新查询')).toBeVisible()
    await expect(button(page, '预览包装')).toHaveCount(0)
    const receipt = page.getByRole('status').filter({ has: button(page, '重新查询') })
    await expect(receipt).toContainText(/交易回执与预期不符|暂未确认结果/)
    await expect(page.getByText(/^交易已上链/)).toHaveCount(0)
    await setMode(page, '')
    await button(page, '重新查询').click()
    await expect(page.getByText(/交易已上链/)).toBeVisible()
    expect(await page.evaluate(() => window.fake.sent)).toHaveLength(1)
  })
}

test('等待钱包确认期间取消离开仍可跟踪原交易', async ({ page }) => {
  await setup(page, 'prompt')
  await prepare(page)
  await button(page, '确认并在钱包中签名').click()
  await expect(button(page, '等待钱包确认')).toBeVisible()
  await Promise.all([
    page.waitForEvent('dialog').then((d) => d.dismiss()),
    page.getByRole('link', { name: '时间戳转换' }).click(),
  ])
  await expect(page).toHaveURL('/weth')
  await page.evaluate(() => window.dispatchEvent(new Event('finishPrompt')))
  await expect(page.getByText(/交易已上链/)).toBeVisible()
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(1)
})

test('等待钱包期间切换工具，返回后恢复哈希并核验而不重发', async ({ page }) => {
  await setup(page, 'prompt')
  await prepare(page)
  await button(page, '确认并在钱包中签名').click()
  await expect(button(page, '等待钱包确认')).toBeVisible()
  await Promise.all([
    page.waitForEvent('dialog').then((d) => d.accept()),
    page.getByRole('link', { name: '时间戳转换' }).click(),
  ])
  await expect(page).toHaveURL('/time')
  await page.getByRole('link', { name: 'ETH 包装与解包' }).click()
  await expect(page.getByText('已恢复本地交易进度，请连接原账户。')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('finishPrompt')))
  const hash = '0x' + 'ab'.repeat(32)
  const link = page.getByRole('link', { name: '在 Etherscan 查看交易 ' + hash })
  await expect(link).toHaveAttribute('href', 'https://etherscan.io/tx/' + hash)
  await expect(link).toHaveText('0xabababab…abababab')
  await connectDefault(page)
  await button(page, '重新查询').click()
  await expect(page.getByText(/交易已上链/)).toBeVisible()
  expect(await page.evaluate(() => window.fake.sent.length)).toBe(1)
})

test('仅移除本工具损坏的进度并保留其他工具数据', async ({ page }) => {
  await page.goto('/#/weth')
  await page.evaluate(() => {
    localStorage.setItem('tools:transaction:v1:weth', 'invalid')
    localStorage.setItem('tools:transaction:v1:ens-upgrade', 'other')
  })
  await page.reload()
  const clear = button(page, '移除损坏的进度')
  page.once('dialog', (dialog) => dialog.dismiss())
  await clear.click()
  await expect(clear).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await clear.click()
  await expect(clear).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('tools:transaction:v1:ens-upgrade'))).toBe(
    'other',
  )
})
test('补填错误哈希不覆盖钱包返回的交易哈希', async ({ page }) => {
  await setup(page)
  await prepare(page)
  await setMode(page, 'orphan')
  await button(page, '确认并在钱包中签名').click()
  await page.locator('summary').click()
  await page.getByLabel('钱包中的新交易哈希').fill('0x' + 'ce'.repeat(32))
  await button(page, '重新查询').click()
  await expect(button(page, '重新查询')).toBeVisible()
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('tools:transaction:v1:weth')!).hash),
  ).toBe('0x' + 'ab'.repeat(32))
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(1)
})
test('签名前节点落后则终止发送', async ({ page }) => {
  await setup(page)
  await prepare(page)
  await setMode(page, 'stale-head')
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('区块时间异常')
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(0)
})

test('预览后地址栏已离开 WETH 时禁止发送', async ({ page }) => {
  await setup(page)
  await prepare(page)
  await page.evaluate(() => history.replaceState(history.state, '', '/time'))
  await button(page, '确认并在钱包中签名').click()
  await expect(page.getByRole('alert')).toContainText('页面状态已变化')
  expect(await page.evaluate(() => window.fake.sent)).toHaveLength(0)
})
