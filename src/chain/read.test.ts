import { expect, test, vi } from 'vitest'
import { encodeAbiParameters, zeroAddress } from 'viem'
import { blockOf, quantity, readonlyRpc, snapshot } from './read'
import { prices, readFees } from '../tools/gas/fees'
import { balances, owners } from '../tools/balances/query'
import { target, resolve } from '../tools/ens/resolve'
const block = {
  number: '0x1a00000',
  hash: '0x' + '1'.repeat(64),
  baseFeePerGas: '0x64',
  timestamp: '0x66cd1111',
}
const signal = new AbortController().signal
const head = blockOf(block)
function provider(...values: unknown[]) {
  return { on: vi.fn(), removeListener: vi.fn(), request: vi.fn(async () => values.shift()) }
}
test('only allowed reads on mainnet; reorg and network change invalidate result', async () => {
  const wallet = provider('0xa')
  await expect(readonlyRpc(wallet, signal)('eth_sendTransaction')).rejects.toThrow()
  expect(wallet.request).not.toHaveBeenCalled()
  const task = vi.fn(async () => 42)
  await expect(snapshot(wallet, signal, task)).rejects.toThrow(/主网/)
  expect(task).not.toHaveBeenCalled()
  await expect(
    snapshot(provider('0x1', block, { ...block, hash: '0x' + '2'.repeat(64) }), signal, task),
  ).rejects.toThrow(/变化/)
  await expect(snapshot(provider('0x1', block, block, '0xa'), signal, task)).rejects.toThrow(/主网/)
  for (const value of ['0x', '0x0001', '0x-1', '123', 0, '0x' + 'f'.repeat(65)])
    expect(() => quantity(value)).toThrow()
})
test('fee percentiles and fallback reject inconsistent data', async () => {
  const raw = {
    oldestBlock: '0x1',
    baseFeePerGas: ['0x5a', '0x64', '0x68'],
    reward: [
      ['0x0', '0x2', '0x3'],
      ['0x2', '0x4', '0x7'],
    ],
  }
  expect(prices(raw, 2n, 100n)).toMatchObject({ tips: [1n, 3n, 5n], base: 100n, next: 104n })
  expect(() => prices(raw, 3n, 100n)).toThrow()
  expect(() => prices(raw, 2n, 99n)).toThrow()
  const fallback = await readFees(
    async (method) => {
      if (method === 'eth_gasPrice') return '0x65'
      throw Error()
    },
    head,
    signal,
  )
  expect(fallback.tips).toEqual([1n])
})
test('balances keep precision, pin the block, and preserve partial failures', async () => {
  const { list, duplicates } = owners([zeroAddress, zeroAddress, '0x' + '1'.repeat(40)].join(','))
  expect(duplicates).toBe(1)
  const calls: unknown[][] = []
  const result = await balances(list)(
    async (_, params = []) => {
      calls.push(params)
      return params[0] === zeroAddress ? '0x20000000000001' : null
    },
    head,
    signal,
  )
  expect(calls.every((row) => row[1] === block.number)).toBe(true)
  expect(result.sum).toBe(9007199254740993n)
  expect(result.failed).toBe(1)
  expect(result.rows[1]?.amount).toBeUndefined()
  expect(() => owners(zeroAddress + ',invalid')).toThrow()
})
test('missing ERC-20 decimals never defaults to 18', async () => {
  const result = await balances([zeroAddress], '0x1111111111111111111111111111111111111111')(
    async (_, params) => {
      const data = (params?.[0] as { data: string }).data
      return data === '0x313ce567' ? '0x' : '0x' + '0'.repeat(63) + '1'
    },
    head,
    signal,
  )
  expect(result.decimals).toBeUndefined()
  expect(result.sum).toBe(1n)
})
test('ENS normalization and reverse mismatch', async () => {
  expect(target('VITALIK.eth').name).toBe('vitalik.eth')
  expect(() => target('a..eth')).toThrow()
  const reverse = encodeAbiParameters(
    [{ type: 'string' }, { type: 'address' }, { type: 'address' }],
    ['vitalik.eth', zeroAddress, zeroAddress],
  )
  const forward = encodeAbiParameters(
    [{ type: 'bytes' }, { type: 'address' }],
    [('0x' + '1'.padStart(64, '0')) as `0x${string}`, zeroAddress],
  )
  await expect(
    resolve(zeroAddress)(readonlyRpc(provider(reverse, forward), signal), head, signal),
  ).rejects.toThrow(/不一致/)
})
