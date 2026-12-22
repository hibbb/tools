import { test, expect, vi } from 'vitest'
import { toHex, keccak256, type Hex } from 'viem'
import { checkReceipt, type Intent } from './rpc'
import { transaction, WETH } from './contract'
import { decodeIntent, encodeIntent } from './session'
const account = '0x0000000000000000000000000000000000000001'
const original = toHex(1n, { size: 32 }),
  candidate = toHex(2n, { size: 32 }),
  blockHash = toHex(3n, { size: 32 })
const intent: Intent = { account, direction: 'wrap', amount: 1n, after: '0x10' }
const tx = {
  from: account,
  to: WETH,
  blockNumber: '0x11',
  blockHash,
  nonce: '0x3',
  input: '0xd0e30db0',
  value: '0x1',
}
const log = {
  address: WETH,
  topics: [keccak256(toHex('Deposit(address,uint256)')), toHex(BigInt(account), { size: 32 })],
  data: toHex(1n, { size: 32 }),
}
function provider(patch: Record<string, unknown> = {}, status = '0x1', missing = false) {
  return {
    on() {},
    removeListener() {},
    async request({ method, params = [] }: { method: string; params?: unknown[] }) {
      const [hash] = params
      if (method === 'eth_chainId') return '0x1'
      if (method === 'eth_getTransactionByHash') {
        if (hash === original && missing) return null
        return { ...tx, hash, ...(hash === candidate ? patch : {}) }
      }
      if (method === 'eth_getTransactionReceipt')
        return status === 'pending'
          ? null
          : { ...tx, status, transactionHash: hash, logs: status === '0x1' ? [log] : [] }
      if (method === 'eth_getBlockByNumber')
        return { number: '0x11', hash: blockHash, timestamp: '0x1' }
      throw Error(method)
    },
  }
}
test.each(['0x1', '0x0'])('替换交易与回执逐项匹配，历史区块可正常读取 %s', async (status) => {
  const run = (patch: Record<string, unknown>, previous: Hex | undefined) =>
    checkReceipt(provider(patch, status), candidate, intent, previous, vi.fn())
  expect(await run({}, original)).toBe(status === '0x1' ? 'success' : 'failed')
  for (const patch of [
    { input: transaction(account, 'unwrap', 1n).data },
    { value: '0x2' },
    { nonce: '0x4' },
    { blockHash: original },
    { hash: original },
    { from: WETH },
    { chainId: '0x2' },
  ]) {
    expect(await run(patch, original)).toBe('unknown')
  }
  expect(await run({}, undefined)).toBe('unbound')
  expect(
    await checkReceipt(
      provider({}, status),
      original,
      { ...intent, after: '0x11' },
      original,
      vi.fn(),
    ),
  ).toBe('unknown')
})
test('仅从钱包原交易记录 nonce，丢失原交易时替换仍须匹配', async () => {
  const remember = vi.fn()
  expect(await checkReceipt(provider({}, 'pending'), original, intent, original, remember)).toBe(
    'pending',
  )
  expect(remember).toHaveBeenCalledWith('0x3')
  const saved = decodeIntent(encodeIntent({ ...intent, nonce: '0x3' }))
  for (const [nonce, expected] of [
    ['0x3', 'success'],
    ['0x4', 'unknown'],
  ] as const)
    expect(
      await checkReceipt(provider({ nonce }, '0x1', true), candidate, saved, original, remember),
    ).toBe(expected)
  expect(await checkReceipt(provider({}, '0x1', true), candidate, intent, original, remember)).toBe(
    'unbound',
  )
  expect(remember).toHaveBeenCalledTimes(1)
})
